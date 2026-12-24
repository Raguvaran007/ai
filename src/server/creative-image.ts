import { FAST_MODEL_ID, ai } from './ai-client.ts';

export type CreativeStyle =
  | 'realistic_photo'
  | 'traditional'
  | 'modern_fashion'
  | 'cinematic'
  | 'anime'
  | '3d'
  | 'illustration'
  | 'architecture'
  | 'luxury'
  | 'nature'
  | 'design';

export type VisualActionKind = 'create' | 'edit' | 'variation' | 'retrieve' | 'blocked';

export type EditOperationKind =
  | 'none'
  | 'remove_background'
  | 'background_replacement'
  | 'object_removal'
  | 'object_addition'
  | 'outfit_change'
  | 'hairstyle_change'
  | 'color_change'
  | 'enhance_restore'
  | 'style_transfer';

export interface VisualMemoryEntry {
  subjectAnchor: string;
  style: CreativeStyle;
  aspectRatio: '1:1' | '16:9' | '9:16' | '4:3' | '3:4';
  clothing: string;
  hairstyle: string;
  background: string;
  lighting: string;
  lastInternalPrompt: string;
  variationCount: number;
  updatedAt: number;
}

export interface CreativeImagePlan {
  action: VisualActionKind;
  editOperation?: EditOperationKind;
  isFollowUp: boolean;
  style: CreativeStyle;
  aspectRatio: '1:1' | '16:9' | '9:16' | '4:3' | '3:4';
  requestedCount: number;
  internalPrompt: string;
  shortTitle: string;
  blockedMessage?: string;
}

// Per-(userId:conversationId) short-term creative visual continuity cache (bounded)
const visualMemoryMap = new Map<string, VisualMemoryEntry>();
const MAX_VISUAL_MEMORY_KEYS = 400;

function visualKey(userId: number, conversationId: number | null): string {
  return `${userId}:${conversationId ?? 0}`;
}

export function getVisualMemory(userId: number, conversationId: number | null): VisualMemoryEntry | null {
  return visualMemoryMap.get(visualKey(userId, conversationId)) ?? null;
}

export function saveVisualMemory(userId: number, conversationId: number | null, entry: VisualMemoryEntry): void {
  if (visualMemoryMap.size >= MAX_VISUAL_MEMORY_KEYS) {
    const oldestKey = visualMemoryMap.keys().next().value;
    if (oldestKey) visualMemoryMap.delete(oldestKey);
  }
  visualMemoryMap.set(visualKey(userId, conversationId), entry);
}

const BLOCKED_VISUAL_RE =
  /\b(nude|naked|nsfw|porn|explicit\s+sex|xxx|hentai|undress|bikini\s+minor|underage|child\s+sexy|schoolgirl\s+sexy|minor\s+nude|loli|shota|blood\s+gore|deepfake\s+nude)\b/i;

const STYLE_PATTERNS: Array<[CreativeStyle, RegExp]> = [
  ['anime', /\b(anime|manga|chibi|ghibli)\b|அனிமே/i],
  ['3d', /\b(3d|pixar|blender|unreal\s+engine|cgi|isometric\s+3d|clay\s+render)\b/i],
  ['architecture', /\b(architecture|interior\s+design|exterior|building|villa|house\s+design|school\s+campus|office\s+design|modern\s+home)\b|கட்டிடம்/i],
  ['illustration', /\b(illustration|cartoon|vector|painting|watercolor|sketch|digital\s+art|drawing)\b|ஓவியம்/i],
  ['traditional', /\b(traditional|saree|sari|lehenga|kurti|salwar|dhoti|veshti|silk|temple|festive|diwali|pongal)\b|சேலை|பாரம்பரிய/i],
  ['modern_fashion', /\b(modern\s+fashion|streetwear|editorial|fashion|runway|casual\s+chic|blazer|dress|gown)\b|மாடர்ன்/i],
  ['cinematic', /\b(cinematic|movie\s+still|dramatic\s+lighting|film\s+grain|moody|noir)\b|சினிமா/i],
  ['luxury', /\b(luxury|gold|marble|penthouse|supercar|watch|perfume|premium|royal)\b|ஆடம்பர/i],
  ['nature', /\b(nature|mountain|waterfall|beach|forest|sunset|sunrise|hills|river|flower|garden)\b|இயற்கை|மலை|அருவி|கடற்கரை/i],
  ['design', /\b(poster|banner|thumbnail|product\s+shot|mockup|brand|minimalist\s+design|cover)\b/i],
  ['realistic_photo', /\b(realistic|photorealistic|real\s+photo|dslr|portrait|candid|selfie|make\s+realistic|real\s+looking)\b/i],
];

const FOLLOW_UP_RE =
  /^(?:(?:more|another(?:\s+one)?|one\s+more|again|regenerate|same\s+(?:girl|woman|man|person|character|face)|remove\s+(?:the\s+)?(?:background|bg|object|person|watermark)|replace\s+(?:the\s+)?background|blur\s+(?:the\s+)?background|restore|upscale|enhance|add\s+(?:a|an|the)?\s*\w+|different\s+(?:dress|outfit|clothes|saree|hairstyle|hair|pose|location|place|background|angle|style)|change\s+(?:the\s+)?(?:dress|outfit|clothes|saree|hairstyle|hair|pose|location|place|background|lighting|color|colour)|make\s+(?:it\s+)?(?:realistic|cinematic|anime|3d|brighter|darker|traditional|modern|smiling|luxury|sharp|hd)|in\s+(?:a\s+)?(?:red|blue|black|white|green|yellow|pink|purple|gold|silk)\s+(?:saree|sari|dress|kurti|lehenga|outfit|suit)|vera\s+(?:dress|saree|background|pose|photo)|innoru\s+(?:photo|pic)|adhe\s+(?:ponnu|girl))\b|(?:இன்னொன்று|வேறு\s+உடை|அதே\s+பெண்))/i;

export function detectEditOperation(prompt: string): EditOperationKind {
  const low = prompt.toLowerCase();
  if (/\b(remove\s+(?:the\s+)?(?:background|bg)|transparent\s+background|cut\s*out|no\s+background)\b/.test(low)) return 'remove_background';
  if (/\b(replace|change)\s+(?:the\s+)?(?:background|bg|location|place)\b/.test(low)) return 'background_replacement';
  if (/\b(remove|erase|delete)\s+(?:the\s+)?(?!background|bg)\w+/.test(low)) return 'object_removal';
  if (/\b(add|place|put)\s+(?:a|an|the)?\s*\w+/.test(low)) return 'object_addition';
  if (/\b(change|different|wear)\s+(?:the\s+)?(?:dress|outfit|clothes|saree|sari|shirt|suit|kurti)\b/.test(low)) return 'outfit_change';
  if (/\b(change|different)\s+(?:the\s+)?(?:hair|hairstyle|bun|braid)\b/.test(low)) return 'hairstyle_change';
  if (/\b(change\s+colou?r|recolou?r|black\s+and\s+white|monochrome|sepia|warmer|cooler)\b/.test(low)) return 'color_change';
  if (/\b(restore|enhance|upscale|sharpen|denoise|fix\s+blur|hd|4k\s+enhance)\b/.test(low)) return 'enhance_restore';
  if (/\b(make\s+(?:it\s+)?(?:realistic|cinematic|anime|3d|oil\s+painting|sketch|watercolor|cartoon))\b/.test(low)) return 'style_transfer';
  return 'none';
}

const SHORT_CREATIVE_TRIGGER_RE =
  /\b(cute\s+girl|pretty\s+girl|beautiful\s+girl|beautiful\s+woman|handsome\s+man|young\s+woman|indian\s+woman|tamil\s+girl|ponnu|azhagana\s+ponnu|oru\s+ponnu|sunset|waterfall|sports\s+car|dream\s+house|luxury\s+villa|cute\s+puppy|cat\s+portrait|mountain\s+view)\b|அழகான\s+பெண்|பெண்\s+படம்/i;

const VARIATION_LIGHTING = [
  'soft golden-hour sunlight with warm rim lighting',
  'bright natural window daylight with airy highlights',
  'gentle diffused overcast outdoor lighting with crisp true-to-life skin tones',
  'cinematic warm café ambient glow with shallow bokeh background',
  'cool blue-hour twilight ambience accented by soft warm street lights',
];

const VARIATION_CAMERA = [
  'shot on 85mm f/1.8 lens, natural head-and-shoulders framing, shallow depth of field',
  'shot on 50mm f/1.4 lens, candid three-quarter portrait framing, authentic film grain',
  'shot on 35mm lens, environmental half-body portrait showing surroundings, crisp focus on eyes',
  'medium close-up editorial framing, slight natural angle, balanced rule-of-thirds composition',
];

const VARIATION_POSES = [
  'relaxed natural posture with a warm genuine smile and expressive eyes',
  'softly turned over shoulder glancing gently toward camera with a calm smile',
  'seated comfortably leaning slightly forward with relaxed hands and candid warmth',
  'walking gracefully outdoors with gentle movement in hair and fabric',
];

export function detectCreativeStyle(prompt: string, fallback: CreativeStyle = 'realistic_photo'): CreativeStyle {
  for (const [style, re] of STYLE_PATTERNS) {
    if (re.test(prompt)) return style;
  }
  return fallback;
}

export function detectPreferredAspectRatio(
  prompt: string,
  style: CreativeStyle,
  fallback?: '1:1' | '16:9' | '9:16' | '4:3' | '3:4'
): '1:1' | '16:9' | '9:16' | '4:3' | '3:4' {
  const lower = prompt.toLowerCase();
  if (/\b(16:9|landscape|widescreen|desktop\s+wallpaper|youtube\s+thumbnail|banner|wide)\b/.test(lower)) return '16:9';
  if (/\b(9:16|vertical|story|reel|phone\s+wallpaper|mobile\s+wallpaper|full\s+height)\b/.test(lower)) return '9:16';
  if (/\b(4:3)\b/.test(lower)) return '4:3';
  if (/\b(3:4|portrait|vertical\s+photo)\b/.test(lower)) return '3:4';
  if (/\b(1:1|square|avatar|dp|profile\s+pic)\b/.test(lower)) return '1:1';
  if (fallback) return fallback;
  if (style === 'nature' || style === 'cinematic') return '16:9';
  if (/\b(girl|woman|man|person|saree|dress|portrait|fashion|ponnu)\b|பெண்/.test(lower)) return '3:4';
  return '1:1';
}

export function detectImageFollowUpIntent(
  prompt: string,
  hasVisualMemory: boolean
): boolean {
  if (!hasVisualMemory) return false;
  const trimmed = prompt.trim();
  if (trimmed.length > 140) return false;
  return FOLLOW_UP_RE.test(trimmed);
}

export function detectShortCreativeImageRequest(prompt: string): boolean {
  const trimmed = prompt.trim();
  if (!trimmed || trimmed.length > 180) return false;
  // Never steal questions asking "who is", "why", "how", or coding tasks
  if (/^(who|why|how|when|where|what\s+is\s+the\s+meaning|explain|write\s+code|debug|fix)\b/i.test(trimmed)) {
    return false;
  }
  return SHORT_CREATIVE_TRIGGER_RE.test(trimmed);
}

export function detectRequestedImageCount(prompt: string): number {
  const m = prompt.toLowerCase().match(/\b([234])\s+(?:images?|photos?|pics?|pictures?|variations?|options?)\b/);
  if (m) return Math.min(2, Number(m[1])); // keep free-tier friendly (max 2 per turn)
  return 1;
}

export type StudioOutputMode = 'raster' | 'vector';

export function detectVectorKindLabel(prompt: string): 'logo' | 'diagram' | 'illustration' {
  const low = prompt.toLowerCase();
  if (/\b(diagram|flowchart|flow\s+chart|architecture|schema|erd|sequence\s+chart|mind\s*map|org\s*chart|wireframe|blueprint)\b/.test(low)) {
    return 'diagram';
  }
  if (/\b(vector\s+illustration|flat\s+illustration|svg\s+illustration|icon\s+set|line\s+art\s+svg)\b/.test(low)) {
    return 'illustration';
  }
  return 'logo';
}

export function detectStudioOutputMode(
  prompt: string,
  requestedMode: 'auto' | 'raster' | 'vector' = 'auto'
): StudioOutputMode {
  if (requestedMode === 'raster' || requestedMode === 'vector') return requestedMode;
  const low = prompt.trim().toLowerCase();
  if (
    /\b(logo|wordmark|monogram|emblem|brand\s+mark|app\s+icon|favicon|vector|svg|diagram|flowchart|flow\s+chart|architecture\s+diagram|wireframe|mind\s*map|infographic\s+svg|badge\s+icon)\b/.test(
      low
    ) &&
    !/\b(photo\s+of|realistic\s+photo|photorealistic|portrait|selfie|nature|school|building|street|girl|woman|man)\b/.test(
      low
    )
  ) {
    return 'vector';
  }
  return 'raster';
}

function normalizeAdultSubject(text: string): string {
  // Always depict fictional adult subjects for human portrait requests
  return text
    .replace(/\b(cute\s+girl|pretty\s+girl|beautiful\s+girl|young\s+girl|sweet\s+girl|girl|ponnu|azhagana\s+ponnu|oru\s+ponnu)\b/gi, 'fictional young adult woman in her early 20s')
    .replace(/(அழகான\s*பெண்|பெண்)/g, 'fictional young adult South Indian woman in her early 20s')
    .replace(/\b(boy|cute\s+boy)\b/gi, 'fictional young adult man in his early 20s');
}

function styleDescriptor(style: CreativeStyle): string {
  switch (style) {
    case 'traditional':
      return 'editorial South Asian traditional fashion photography, intricate fabric weave, authentic jewelry, warm harmonious colors';
    case 'modern_fashion':
      return 'contemporary fashion magazine editorial photography, crisp styling, refined color grading';
    case 'cinematic':
      return 'cinematic 35mm film still, atmospheric depth, rich contrast, subtle halation, natural color grading';
    case 'anime':
      return 'high-detail modern anime artwork, crisp linework, luminous eyes, painterly background, harmonious palette';
    case '3d':
      return 'polished stylized 3D CGI render, physically based lighting, soft global illumination, crisp surface textures, clean depth of field';
    case 'architecture':
      return 'architectural editorial photography, crisp perspective lines, balanced natural daylight, refined materials and landscaping';
    case 'illustration':
      return 'refined digital illustration, expressive brushwork, balanced composition, harmonious color story';
    case 'luxury':
      return 'high-end luxury editorial photography, refined textures, subtle golden highlights, crisp studio sharpness';
    case 'nature':
      return 'breathtaking fine-art landscape photography, rich atmospheric depth, crisp natural textures, vibrant balanced color';
    case 'design':
      return 'clean modern graphic design composition, crisp visual hierarchy, balanced negative space, cohesive palette';
    default:
      return 'natural photorealistic DSLR portrait photography, authentic skin texture with subtle pores, natural eyes, accurate anatomy, zero artificial plastic smoothing';
  }
}

function buildDeterministicCreativePrompt(params: {
  rawPrompt: string;
  style: CreativeStyle;
  prev: VisualMemoryEntry | null;
  isFollowUp: boolean;
  seedOffset: number;
}): {
  internalPrompt: string;
  subjectAnchor: string;
  clothing: string;
  hairstyle: string;
  background: string;
  lighting: string;
} {
  const lighting = VARIATION_LIGHTING[params.seedOffset % VARIATION_LIGHTING.length];
  const camera = VARIATION_CAMERA[params.seedOffset % VARIATION_CAMERA.length];
  const pose = VARIATION_POSES[params.seedOffset % VARIATION_POSES.length];
  const lower = params.rawPrompt.toLowerCase();

  const rawClean = params.rawPrompt.trim();
  const expandedSimpleSubject =
    /^school$/i.test(rawClean)
      ? 'bright modern welcoming school campus building surrounded by lush green trees, sunlit courtyard, clean pathways, warm morning sky, architectural photography'
      : /^nature$/i.test(rawClean)
        ? 'serene misty mountain valley with emerald pine forests, gentle winding river, golden sunrise rays breaking through soft clouds, fine-art landscape photography'
        : /^temple$/i.test(rawClean)
          ? 'majestic traditional South Indian carved stone temple courtyard bathed in soft golden sunrise light, serene atmosphere, architectural photography'
          : /^beach$/i.test(rawClean)
            ? 'tranquil tropical coastal beach with gentle turquoise waves, soft golden sand, warm sunset horizon, fine-art photography'
            : /^house$/i.test(rawClean)
              ? 'modern sunlit contemporary home surrounded by landscaped greenery, warm wooden accents, large glass windows, golden-hour architectural photography'
              : /^(?:cute\s+adult\s+woman|cute\s+girl)$/i.test(rawClean)
                ? 'fictional young adult woman in her early 20s with a warm natural smile and expressive eyes'
                : normalizeAdultSubject(rawClean);

  let subjectAnchor = params.isFollowUp && params.prev
    ? params.prev.subjectAnchor
    : expandedSimpleSubject;

  let clothing = params.isFollowUp && params.prev
    ? params.prev.clothing
    : params.style === 'traditional'
      ? 'elegant handloom silk saree with subtle gold border and delicate minimal jewelry'
      : params.style === 'modern_fashion'
        ? 'tasteful contemporary smart-casual outfit in soft neutral and pastel tones'
        : 'tasteful casual modern attire in complementary soft natural colors';

  let hairstyle = params.isFollowUp && params.prev
    ? params.prev.hairstyle
    : 'natural flowing dark hair softly framing the face';

  let background = params.isFollowUp && params.prev
    ? params.prev.background
    : 'softly blurred sunlit garden courtyard with lush greenery and subtle warm architecture';

  // Apply explicit follow-up overrides while keeping character identity anchored
  if (/\b(different\s+(?:dress|outfit|clothes|saree)|vera\s+(?:dress|saree)|வேறு\s+உடை)\b/i.test(lower)) {
    const outfits = [
      'deep emerald green silk saree with delicate antique earrings',
      'pastel lavender modern kurti with subtle embroidered neckline',
      'classic ivory linen dress with soft woven scarf',
      'crimson contemporary lehenga-inspired festive ensemble',
    ];
    clothing = outfits[params.seedOffset % outfits.length];
  } else if (/\b(red|blue|black|white|green|yellow|pink|purple|gold)\s+(?:saree|sari|dress|kurti|lehenga|outfit|suit)\b/i.test(lower)) {
    const m = lower.match(/\b(red|blue|black|white|green|yellow|pink|purple|gold)\s+(saree|sari|dress|kurti|lehenga|outfit|suit)\b/i);
    if (m) clothing = `elegant ${m[1]} ${m[2]} with tasteful refined styling`;
  }

  if (/\b(different\s+hair|hairstyle|bun|braid|curly|short\s+hair|ponytail)\b/i.test(lower)) {
    const hairs = [
      'soft low braided hairstyle with subtle loose strands',
      'classic loose wavy hair with natural volume',
      'elegant low bun adorned with a subtle fresh jasmine accent',
      'relaxed high ponytail framing the face naturally',
    ];
    hairstyle = hairs[params.seedOffset % hairs.length];
  }

  if (/\b(background|location|place|beach|mountain|cafe|café|rain|street|temple|city|home|garden|sunset)\b/i.test(lower)) {
    if (/\bbeach\b/i.test(lower)) background = 'scenic coastal beach at golden hour with gentle turquoise waves';
    else if (/\bmountain|hills\b/i.test(lower)) background = 'misty green South Indian hill viewpoint overlooking layered valleys';
    else if (/\bcafe|café\b/i.test(lower)) background = 'cozy warm sunlit artisanal café interior with soft bokeh lights';
    else if (/\brain\b/i.test(lower)) background = 'serene rain-softened street with warm reflections and gentle mist';
    else if (/\btemple\b/i.test(lower)) background = 'timeless carved South Indian heritage courtyard in soft morning light';
    else if (/\bcity\b/i.test(lower)) background = 'stylish urban promenade at twilight with warm blurred bokeh lights';
    else {
      const bgs = [
        'peaceful seaside terrace overlooking calm blue water at dusk',
        'airy boutique conservatory filled with sunlit indoor plants',
        'scenic mountain balcony with cool morning mist',
      ];
      background = bgs[params.seedOffset % bgs.length];
    }
  }

  const isHumanPortrait = /\b(woman|man|girl|boy|person|portrait|ponnu|saree|dress|fashion|face|model)\b|பெண்/i.test(
    `${subjectAnchor} ${params.rawPrompt}`
  );

  const internalPrompt = isHumanPortrait
    ? [
        `${subjectAnchor},`,
        `wearing ${clothing},`,
        `${hairstyle},`,
        `${pose},`,
        `set in ${background},`,
        `${lighting},`,
        `${camera},`,
        `${styleDescriptor(params.style)},`,
        'clean composition, crisp natural details, no watermark, no text, no distortion, no extra fingers.',
      ].join(' ')
    : [
        `${params.rawPrompt.trim()},`,
        `${styleDescriptor(params.style)},`,
        `${lighting},`,
        `${camera},`,
        'ultra-detailed, balanced composition, harmonious colors, no watermark, no text overlay.',
      ].join(' ');

  return { internalPrompt, subjectAnchor, clothing, hairstyle, background, lighting };
}

export async function planCreativeImageRequest(params: {
  userId: number;
  conversationId: number | null;
  userPrompt: string;
  hasImageAttachment: boolean;
  isEditIntent: boolean;
  conversationContext?: string;
}): Promise<CreativeImagePlan> {
  const trimmed = params.userPrompt.trim();

  if (BLOCKED_VISUAL_RE.test(trimmed)) {
    return {
      action: 'blocked',
      isFollowUp: false,
      style: 'realistic_photo',
      aspectRatio: '1:1',
      requestedCount: 0,
      internalPrompt: '',
      shortTitle: 'Blocked request',
      blockedMessage:
        'I cannot generate explicit or unsafe imagery. I can create tasteful portraits, fashion, scenic, or artistic images instead.',
    };
  }

  const prev = getVisualMemory(params.userId, params.conversationId);
  const isFollowUp = !params.hasImageAttachment && detectImageFollowUpIntent(trimmed, Boolean(prev));
  const style = detectCreativeStyle(trimmed, isFollowUp && prev ? prev.style : 'realistic_photo');
  const aspectRatio = detectPreferredAspectRatio(trimmed, style, isFollowUp && prev ? prev.aspectRatio : undefined);
  const requestedCount = detectRequestedImageCount(trimmed);
  const seedOffset = prev ? prev.variationCount + 1 : Math.floor(Math.random() * 5);

  const action: VisualActionKind =
    params.hasImageAttachment && params.isEditIntent
      ? 'edit'
      : isFollowUp
        ? 'variation'
        : 'create';
  const editOperation = detectEditOperation(trimmed);

  const det = buildDeterministicCreativePrompt({
    rawPrompt: trimmed,
    style,
    prev,
    isFollowUp,
    seedOffset,
  });

  let finalInternalPrompt = det.internalPrompt;

  // Use fast AI creative director to polish short/ambiguous English/Tamil/Tanglish prompts into vivid image prompts
  if (action !== 'edit' && process.env.GEMINI_API_KEY?.trim()) {
    try {
      const directorSystem = [
        'You are an expert visual art director translating a user request (English, Tamil, or Tanglish) into ONE single high-craft image generation prompt.',
        'Rules:',
        '- For any human/girl/boy/person request, depict a fictional ADULT (early 20s to 30s) in tasteful attire.',
        '- Specify natural facial expression, realistic skin texture, clothing details, hairstyle, pose, background, lighting, camera lens, color palette, and artistic style.',
        '- Keep character identity consistent if a previous description is provided, changing only what the user asked to modify.',
        '- Add fresh creative variation so repeated requests never look identical.',
        '- Return ONLY the final image prompt text (max 95 words). No quotes, no markdown, no explanations.',
      ].join('\n');

      const directorInput = [
        `User request: ${trimmed}`,
        `Target style: ${style.replace(/_/g, ' ')}`,
        `Aspect ratio: ${aspectRatio}`,
        prev && isFollowUp
          ? `Previous image continuity (keep same fictional adult identity unless changed): ${prev.subjectAnchor}; previous outfit: ${prev.clothing}; previous hair: ${prev.hairstyle}; previous background: ${prev.background}`
          : '',
        params.conversationContext ? `Recent chat context: ${params.conversationContext.slice(0, 350)}` : '',
        `Creative direction hint: ${det.lighting}; ${det.clothing}; ${det.background}`,
      ]
        .filter(Boolean)
        .join('\n');

      const res = await ai.interactions.create({
        model: FAST_MODEL_ID,
        input: directorInput,
        system_instruction: directorSystem,
        generation_config: { thinking_level: 'minimal' },
        store: false,
      });
      const polished = (res.output_text || '').trim().replace(/^["'`]+|["'`]+$/g, '');
      if (polished.length >= 25 && polished.length <= 1200) {
        finalInternalPrompt = polished;
      }
    } catch {
      // Deterministic rich creative prompt remains ready cleanly
    }
  }

  // Persist short-term visual continuity for follow-ups ("Same girl", "Different dress", "More", etc.)
  saveVisualMemory(params.userId, params.conversationId, {
    subjectAnchor: det.subjectAnchor,
    style,
    aspectRatio,
    clothing: det.clothing,
    hairstyle: det.hairstyle,
    background: det.background,
    lighting: det.lighting,
    lastInternalPrompt: finalInternalPrompt,
    variationCount: seedOffset,
    updatedAt: Date.now(),
  });

  const shortTitle =
    action === 'edit'
      ? 'Edited Image'
      : action === 'variation'
        ? 'Creative Variation'
        : trimmed.slice(0, 60) || 'Generated Image';

  return {
    action,
    editOperation,
    isFollowUp,
    style,
    aspectRatio,
    requestedCount,
    internalPrompt: finalInternalPrompt,
    shortTitle,
  };
}
