import dns from 'node:dns/promises';
import net from 'node:net';

// Per-user in-memory sliding window rate limiter
const requestBuckets = new Map<string, number[]>();

export function checkRateLimit(key: string, maxPerMinute: number): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const windowMs = 60_000;
  const timestamps = (requestBuckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (timestamps.length >= maxPerMinute) {
    const oldest = timestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    requestBuckets.set(key, timestamps);
    return { allowed: false, retryAfterSec };
  }
  timestamps.push(now);
  requestBuckets.set(key, timestamps);
  return { allowed: true, retryAfterSec: 0 };
}

export function isPrivateIpAddress(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  if (normalized === '::1' || normalized === '0:0:0:0:0:0:0:1') return true;
  if (normalized.startsWith('fe80:') || normalized.startsWith('fc') || normalized.startsWith('fd')) {
    return true;
  }
  const v4Match = normalized.startsWith('::ffff:') ? normalized.slice(7) : normalized;
  if (!net.isIPv4(v4Match)) {
    return net.isIPv6(normalized) ? false : true;
  }
  const parts = v4Match.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

export async function validatePublicUrl(rawUrl: string): Promise<{ safe: boolean; url?: URL; reason?: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { safe: false, reason: 'Invalid URL format.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { safe: false, reason: 'Only http and https URLs are permitted.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return { safe: false, reason: 'Private or local network hosts are blocked.' };
  }

  if (net.isIP(host)) {
    if (isPrivateIpAddress(host)) {
      return { safe: false, reason: 'Private IP addresses are blocked.' };
    }
    return { safe: true, url: parsed };
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (!records.length) {
      return { safe: false, reason: 'Host could not be resolved.' };
    }
    for (const rec of records) {
      if (isPrivateIpAddress(rec.address)) {
        return { safe: false, reason: 'Resolved address is private or loopback and was blocked.' };
      }
    }
    return { safe: true, url: parsed };
  } catch {
    return { safe: false, reason: 'DNS lookup failed for the requested host.' };
  }
}

export function isSensitiveMemoryContent(text: string): boolean {
  const patterns = [
    /\b(password|passwd|pwd)\s*[:=]\s*\S+/i,
    /\b(api[_ -]?key|secret[_ -]?key|access[_ -]?token|private[_ -]?key)\s*[:=]\s*\S+/i,
    /\b(bearer|sk-|AIza|ghp_|gho_|AKIA)[A-Za-z0-9_\-.]{10,}/i,
    /-----BEGIN\s+(RSA|EC|OPENSSH|PRIVATE)\s+KEY-----/i,
    /\b\d{3}-\d{2}-\d{4}\b/,
    /\b(?:\d[ -]*?){13,19}\b/,
    /\b(otp|pin\s*code|cvv|cvc)\s*[:=]?\s*\d{3,8}\b/i,
  ];
  return patterns.some((re) => re.test(text));
}

const TANGLISH_WORDS_RE =
  /\b(eppadi|epdi|eppo|iruka|irukka|irukeenga|irukinga|nallairuka|nalla\s+iruka|sollu|sollunga|enaku|enakku|unaku|unakku|enakaga|romba|machan|machi|chella|chellam|kutty|kanna|saptiya|saaptiya|sapten|thoongu|thoongala|paatu|paadu|padu|kavithai|kaadhal|kadhal|enna|panra|panreenga|pesalam|pesalama|vanakkam|nandri|seri|aama|illa|theriyala|pudikkum|pudikum|pidikkum|miss\s+panren|unna|indha|andha|innaiku|naalaiku|azhaga|enakkum|unakkum|amma|appa|thambi|akka|thangachi|peru|pathi|anupu|anuppu|kaatu|kaattu|veedu|mazhai|kural|mood\s+seri|hi\s+di|hi\s+da|good\s+night\s+di|love\s+you\s+di|veetla)\b/i;

export function detectLanguage(text: string): 'ta' | 'en' | 'ta-en' {
  const tamilChars = (text.match(/[\u0B80-\u0BFF]/g) ?? []).length;
  const latinChars = (text.match(/[A-Za-z]/g) ?? []).length;
  if (tamilChars > 0 && latinChars > 10 && tamilChars / (tamilChars + latinChars) < 0.75) {
    return 'ta-en';
  }
  if (tamilChars > 0) return 'ta';
  if (TANGLISH_WORDS_RE.test(text)) return 'ta-en';
  return 'en';
}

export function detectIntent(
  text: string,
  assistantType: string,
  hasDocumentAttachment: boolean,
  hasImageAttachment: boolean
): string {
  const lower = text.toLowerCase();
  if (hasImageAttachment) return 'vision';
  if (assistantType === 'developer') return 'coding';
  if (assistantType === 'research') return 'research';
  if (hasDocumentAttachment) return 'document';
  if (/\b(translate|translation|மொழிபெயர்|tamil to english|english to tamil)\b/i.test(text)) {
    return 'translation';
  }
  if (
    /\b(calculate|compute|solve|equation|percentage|interest|sqrt|sin|cos|convert|sum|average|mean|median|std|variance|matrix)\b/.test(
      lower
    ) ||
    /^\s*[\d\s+\-*/^()%.,]+\s*\??$/.test(text)
  ) {
    return 'math';
  }
  if (
    /\b(code|debug|function|typescript|javascript|python|sql|c#|angular|react|asp\.net|api|error|exception|compile|algorithm|regex|schema)\b/.test(
      lower
    ) ||
    text.includes('```')
  ) {
    return 'coding';
  }
  if (
    /\b(chart|plot|graph|bar chart|line chart|pie chart|visualize|visualise|comparison table)\b/.test(
      lower
    )
  ) {
    return 'data';
  }
  if (
    /\b(latest|today|current|news|recent|2025|2026|price|weather|score|release|who won|stock|update)\b/.test(
      lower
    )
  ) {
    return 'research';
  }
  return 'general';
}

export function extractDirectMathExpression(text: string): string | null {
  const cleaned = text
    .trim()
    .replace(/[×✕]/g, '*')
    .replace(/÷/g, '/')
    .replace(/[−–—]/g, '-')
    .replace(/,/g, '')
    .replace(/\?+$/, '')
    .trim();

  // Percentage phrase: "15% of 2400" / "calculate 15% of 2400"
  const pctMatch = cleaned.match(
    /^(?:(?:calculate|compute|what\s+is|find|evaluate)\s+)?(\d+(?:\.\d+)?%\s*(?:of)\s*\d+(?:\.\d+)?)$/i
  );
  if (pctMatch) {
    return pctMatch[1].replace(/\bof\b/i, '*').replace(/\s+/g, ' ');
  }

  // Direct arithmetic expression, optionally prefixed by "calculate" / "compute" / "what is" / "solve"
  const exprMatch = cleaned.match(
    /^(?:(?:calculate|compute|evaluate|what\s+is|solve|find)\s+)?([\d\s+\-*/^().%]+)\s*\.?$/i
  );
  if (!exprMatch) return null;

  const candidate = exprMatch[1].replace(/\.+$/, '').trim();
  if (!/\d/.test(candidate)) return null;
  if (!/[+\-*/^%]/.test(candidate)) return null;
  // Must not look like a date like 2026-12-20
  if (/^\d{4}-\d{2}-\d{2}$/.test(candidate)) return null;
  // Length guard
  if (candidate.length > 120) return null;

  return candidate;
}

export type ArtifactFormat =
  | 'pdf'
  | 'docx'
  | 'xlsx'
  | 'pptx'
  | 'csv'
  | 'txt'
  | 'md'
  | 'json'
  | 'html'
  | 'zip';

export interface QueryRoutingPlan {
  language: 'ta' | 'en' | 'ta-en';
  intent: string;
  routingProfile: string;
  fastPath: boolean;
  needsWebSearch: boolean;
  needsDocuments: boolean;
  needsMemory: boolean;
  needsToolLoop: boolean;
  directMathExpr: string | null;
  artifactFormat: ArtifactFormat | null;
  memorySaveText: string | null;
  isPoetryRequest: boolean;
}

export function extractMemorySaveContent(text: string): string | null {
  const match = text.trim().match(/^(?:please\s+)?remember\s+(?:that\s+)?(.{4,400})$/i);
  if (!match) return null;
  return match[1].trim().replace(/\.$/, '');
}

export function detectRequestedArtifactFormat(text: string): ArtifactFormat | null {
  const trimmed = text.trim();
  const lower = trimmed.toLowerCase();
  const words = lower.split(/\s+/).filter(Boolean);

  // Never hijack explicit programming/code-only requests unless they explicitly ask for a downloadable file
  const wantsSourceCodeOnly =
    /\b(code|script|program|angular|react|asp\.net|c#|typescript|python\s+code|sql\s+query|source\s+code)\b/.test(
      lower
    ) && !/\b(zip|bundle|archive|pdf|docx?|xlsx?|pptx?|file|download|export)\b/.test(lower);
  if (wantsSourceCodeOnly) return null;

  // Don't hijack "how do I make a PDF" / "what is a PDF" informational questions
  const isInformationalQuestion =
    /^(what\s+is|what\s+are|how\s+to|how\s+do|why\s+is|explain\s+what|difference\s+between)\b/.test(lower) &&
    !/\b(kudu|pannu|convert|export|download|generate\s+it|make\s+it)\b/.test(lower);
  if (isInformationalQuestion) return null;

  const actionVerb =
    /\b(create|creat|crte|generate|genrate|make|mke|build|export|draft|prepare|write|produce|download|downloadable|save|turn|change|convert|convrt|give|send|put|same\s+content|previous\s+answer|idha|idhai|atha|athai|adhu|kudu|kudunga|pannu|panni|venum|aaku|akku|uruvakku)\b/.test(
      lower
    ) ||
    /(உருவாக்கு|ஆக்கு|கொடு|கொடுங்க|மாற்று|வேணும்|வேண்டும்|சேவ்|டவுன்லோட்|அனுப்பு)/.test(trimmed);

  // Also allow very short direct format commands like "PDF", "Make PDF", "In Word", "Excel please"
  const isShortFormatCommand =
    words.length <= 6 &&
    /\b(pdf|pdff|docx?|word|wordd|xlsx?|excel|exel|excell|xls|pptx?|powerpoint|powepoint|ppt|slides?|csv|txt|md|markdown|html|json|zip)\b/.test(
      lower
    );

  // Tamil/Tanglish suffix patterns like "PDF la kudu", "PDF ah kudu", "Word la"
  const hasIndicFilePattern =
    /\b(pdf|pdff|word|docx?|excel|exel|xlsx?|xls|ppt|pptx?|csv|txt|md|json|zip)\s*(?:la|ah|aah|aa|ku|nu|file|format)\b/.test(
      lower
    );

  if (!actionVerb && !isShortFormatCommand && !hasIndicFilePattern) return null;

  // Priority order matters: check explicit target format in conversion phrases ("convert to X", "in X", "as X", "into X")
  const targetMatch = lower.match(
    /\b(?:to|into|as|in)\s+(?:a\s+|an\s+)?(pdf|pdff|docx|doc|word|wordd|xlsx|xls|excel|exel|excell|pptx|ppt|powerpoint|powepoint|slides|slide\s*deck|presentation|csv|txt|text|md|markdown|html|json|zip)\b/
  );
  const candidate = targetMatch ? targetMatch[1] : lower;

  const mapToken = (s: string): ArtifactFormat | null => {
    if (/\b(pptx?|powerpoint|powepoint|slide\s*deck|slides|presentation)\b/.test(s)) return 'pptx';
    if (/\b(xlsx?|excel|exel|excell|spreadsheet|workbook|mark\s*sheet|marks?\s*list)\b/.test(s)) return 'xlsx';
    if (/\b(pdf|pdff)\b/.test(s) || /பிடிஎஃப்|பிடிஎப்/.test(trimmed)) return 'pdf';
    if (/\b(docx?|word|wordd|ms\s+word)\b/.test(s) || /வேர்டு/.test(trimmed)) return 'docx';
    if (/\b(csv)\b/.test(s)) return 'csv';
    if (/\b(zip|archive|bundle)\b/.test(s)) return 'zip';
    if (
      /\b(html)\b/.test(s) ||
      (/\b(landing\s+page\s+preview|working\s+website|interactive\s+html|web\s+page)\b/.test(s) &&
        !/\b(angular|react|asp\.net|c#|typescript)\b/.test(s))
    ) {
      return 'html';
    }
    if (/\b(json)\b/.test(s)) return 'json';
    if (/\b(markdown|md\s+file|readme\s+file)\b/.test(s) || (words.length <= 4 && /\bmd\b/.test(s))) return 'md';
    if (/\b(txt|text\s+file|plain\s+text)\b/.test(s)) return 'txt';
    return null;
  };

  const mapped = mapToken(candidate) ?? mapToken(lower);
  if (mapped) return mapped;

  if (/\b(resume|cv)\b/.test(lower) && actionVerb) {
    return 'pdf';
  }
  if (/\b(make\s+it\s+downloadable|downloadable|download\s+file|file\s+la\s+kudu)\b/.test(lower)) {
    return 'pdf';
  }
  return null;
}

export function detectRevisionOrConversionIntent(
  text: string,
  hasExistingArtifact: boolean
): { isRevision: boolean; isConversion: boolean } {
  const lower = text.trim().toLowerCase();

  const isConversion =
    /\b(convert|convrt|turn\s+(?:this|it|that)\s+into|export\s+(?:this|it|that)?\s*(?:as|to|into)|same\s+content\s+in|change\s+format|in\s+another\s+format|save\s+(?:this|it)\s+as)\b/.test(
      lower
    ) ||
    /(மாற்று|மாத்தி|வேற\s*format)/.test(text);

  if (!hasExistingArtifact) {
    return { isRevision: false, isConversion };
  }

  const isRevision =
    /\b(add\s+more|more\s+details|expand|elaborate|include\s+(?:more|a|an|another)|remove\s+(?:the|this|section|column|row)|delete\s+(?:the|section|column|row)|update\s+(?:the|this)|edit\s+(?:the|this)|modify\s+(?:the|this)|change\s+(?:the\s+)?(?:design|color|colour|colors|colours|theme|style|font|layout|orientation|title|heading|language)|make\s+(?:it\s+)?(?:landscape|portrait|dark|light|minimal|colorful|professional|longer|shorter|simpler|detailed)|add\s+(?:another\s+|a\s+|new\s+)?(?:column|row|table|section|slide|page|chart|summary|image|footer|header)|translate\s+(?:this|it|the\s+document)?\s*(?:to|into)|in\s+tamil|tamil\s+la|regenerate|redo|improve\s+(?:this|it|the\s+design))\b/.test(
      lower
    ) ||
    /(கூடுதல்\s*விவரம்|டிசைன்\s*மாற்று|நிறம்\s*மாற்று|காலம்\s*சேர்|தமிழில்\s*மாற்று|புதிதாக\s*உருவாக்கு)/.test(text);

  return { isRevision, isConversion };
}

export function classifyQueryComplexity(params: {
  text: string;
  mode: 'instant' | 'standard' | 'deep_research';
  assistantType: 'assistant' | 'developer' | 'research' | 'companion';
  webSearchToggle: boolean;
  globalWebSearchAllowed: boolean;
  memoryEnabled: boolean;
  hasDocumentAttachment: boolean;
  hasImageAttachment: boolean;
}): QueryRoutingPlan {
  const {
    text,
    mode,
    assistantType,
    webSearchToggle,
    globalWebSearchAllowed,
    memoryEnabled,
    hasDocumentAttachment,
    hasImageAttachment,
  } = params;

  const trimmed = text.trim();
  const lower = trimmed.toLowerCase();
  const language = detectLanguage(trimmed);
  const directMathExpr = !hasImageAttachment && !hasDocumentAttachment ? extractDirectMathExpression(trimmed) : null;
  const memorySaveText = memoryEnabled ? extractMemorySaveContent(trimmed) : null;
  const artifactFormat = !hasImageAttachment ? detectRequestedArtifactFormat(trimmed) : null;

  const isGreeting =
    /^(hi|hello|hey|hai|vanakkam|வணக்கம்|good\s+(morning|afternoon|evening)|how\s+are\s+you|who\s+are\s+you|thanks|thank\s+you|bye|ok|okay)[!.\s?]*$/i.test(
      trimmed
    );

  const wantsCodeExplicitly = /\b(code|svg\s+code|html\s+code|css\s+code|source\s+code|script|program|angular|react|typescript|javascript|python|c#|asp\.net|sql\s+query|java|function|class|component|login\s+page)\b/i.test(
    lower
  );

  const isImageEditRequest =
    hasImageAttachment &&
    /\b(edit|change\s+(?:the\s+)?background|remove|replace|add\s+a|recolor|enhance|retouch|transform|style\s+transfer|make\s+it|blur\s+background)\b/i.test(
      lower
    );

  const isLogoRequest =
    !wantsCodeExplicitly &&
    /\b(logo|wordmark|monogram|emblem|brand\s+mark|app\s+icon)\b/i.test(lower) &&
    /\b(create|generate|design|make|draw|build)\b/i.test(lower);

  const isDiagramRequest =
    !wantsCodeExplicitly &&
    /\b(flowchart|architecture\s+diagram|sequence\s+diagram|er\s+diagram|system\s+diagram|block\s+diagram|mind\s*map|svg\s+diagram)\b/i.test(
      lower
    ) &&
    /\b(create|generate|design|make|draw|show|build)\b/i.test(lower);

  const isRasterImageRequest =
    !wantsCodeExplicitly &&
    !isLogoRequest &&
    !isDiagramRequest &&
    !hasImageAttachment &&
    ((/\b(image|photo|photograph|picture|pic|wallpaper|background|poster|banner|illustration|realistic|painting|render|portrait|mountain|landscape|thumbnail|ui\s+mockup)\b/i.test(
      lower
    ) &&
      /\b(create|generate|make|draw|design|render|paint|show\s+me\s+a|give\s+me\s+a|send\s+me\s+a|anuppu|kudu|uruvakku)\b/i.test(
        lower
      )) ||
      /(படம்|போட்டோ|ஓவியம்).*(உருவாக்கு|வரை|கொடு|காட்டு|அனுப்பு|வேணும்|வேண்டும்)/.test(trimmed) ||
      (/\b(cute\s+girl|pretty\s+girl|beautiful\s+girl|beautiful\s+woman|young\s+woman|handsome\s+man|azhagana\s+ponnu|oru\s+ponnu|tamil\s+girl|indian\s+woman)\b/i.test(
        lower
      ) &&
        trimmed.length <= 160 &&
        !/^(who|why|how|when|where|what\s+is\s+the\s+meaning|explain|write\s+code|debug|fix)\b/i.test(trimmed)) ||
      (/(அழகான\s+பெண்|அழகான\s+மலை|அழகான\s+இயற்கை)/.test(trimmed) && trimmed.length <= 120));

  const isPoetryRequest =
    /\b(poem|poetry|kavithai|கவிதை|love\s+letter|romantic\s+note|shayari|verse|sonnet)\b/i.test(lower);

  const isChartRequest =
    /\b(chart|plot|graph|bar\s+chart|line\s+chart|pie\s+chart|visualize|visualise|sales\s+chart)\b/i.test(
      lower
    );

  const isDebugRequest = /\b(debug|fix\s+this|stack\s*trace|nullreference|typeerror|syntax\s+error|exception|not\s+working|crash)\b/i.test(
    lower
  );

  const isTranslation = /\b(translate|translation|மொழிபெயர்|tamil\s+to\s+english|english\s+to\s+tamil|in\s+tamil)\b/i.test(
    lower
  );

  let intent = detectIntent(trimmed, assistantType, hasDocumentAttachment, hasImageAttachment);
  let routingProfile = 'helium-flash';

  if (memorySaveText) {
    intent = 'memory';
    routingProfile = 'helium-knowledge';
  } else if (isImageEditRequest) {
    intent = 'image_editing';
    routingProfile = 'helium-edit';
  } else if (hasImageAttachment) {
    intent = 'image_understanding';
    routingProfile = 'helium-vision';
  } else if (artifactFormat) {
    intent =
      artifactFormat === 'xlsx' || artifactFormat === 'csv'
        ? 'spreadsheet_generation'
        : artifactFormat === 'pptx'
          ? 'presentation_generation'
          : artifactFormat === 'html'
            ? 'website_creation'
            : 'document_creation';
    routingProfile = 'helium-creator';
  } else if (isLogoRequest) {
    intent = 'logo_generation';
    routingProfile = 'helium-imagine';
  } else if (isDiagramRequest) {
    intent = 'diagram';
    routingProfile = 'helium-imagine';
  } else if (isRasterImageRequest) {
    intent = 'image_generation';
    routingProfile = 'helium-imagine';
  } else if (directMathExpr) {
    intent = 'math';
    routingProfile = 'helium-analytics';
  } else if (isChartRequest) {
    intent = 'chart_generation';
    routingProfile = 'helium-analytics';
  } else if (isDebugRequest) {
    intent = 'debugging';
    routingProfile = 'helium-developer';
  } else if (wantsCodeExplicitly || assistantType === 'developer') {
    intent = 'programming';
    routingProfile = 'helium-developer';
  } else if (hasDocumentAttachment) {
    intent = 'document_analysis';
    routingProfile = 'helium-knowledge';
  } else if (isTranslation) {
    intent = 'translation';
    routingProfile = 'helium-flash';
  } else if (mode === 'deep_research' || assistantType === 'research') {
    intent = 'research';
    routingProfile = 'helium-research';
  }

  const isSimpleDefinitionOrExplain =
    trimmed.length <= 220 &&
    !hasDocumentAttachment &&
    !hasImageAttachment &&
    !webSearchToggle &&
    !artifactFormat &&
    !isLogoRequest &&
    !isDiagramRequest &&
    !isRasterImageRequest &&
    !isChartRequest &&
    (isGreeting ||
      Boolean(directMathExpr) ||
      /^(what\s+is|what\s+are|define|explain|difference\s+between|how\s+does|translate|give\s+me\s+(an?\s+)?example|write\s+(a|an|simple|basic)|generate\s+(a|an|simple|basic)|create\s+(a|an|simple|basic))/i.test(
        trimmed
      ) ||
      intent === 'translation');

  const asksForCurrentInfo =
    /\b(latest|today|current|news|recent|this\s+week|this\s+month|right\s+now|live|price|weather|score|stock|who\s+won|release\s+date|2025|2026|2027)\b/i.test(
      lower
    );

  const mentionsDocuments =
    hasDocumentAttachment ||
    /\b(uploaded|document|pdf|file|attached|report|notes|resume|contract|spreadsheet|this\s+doc)\b/i.test(lower);

  const mentionsMemory =
    /\b(remember|my\s+preference|my\s+project|what\s+did\s+i|earlier|previous|my\s+name|you\s+know\s+about\s+me)\b/i.test(
      lower
    );

  const needsChartOrDateOrAnalysis =
    isChartRequest ||
    /\b(days\s+between|add\s+\d+\s+days|today'?s?\s+date|current\s+time|read\s+https?:|fetch\s+https?:)\b/i.test(
      lower
    ) ||
    /https?:\/\/\S+/i.test(trimmed);

  const isCompanionChat = assistantType === 'companion';

  const needsWebSearch =
    globalWebSearchAllowed &&
    !artifactFormat &&
    !isLogoRequest &&
    !isDiagramRequest &&
    !isRasterImageRequest &&
    !isImageEditRequest &&
    !memorySaveText &&
    (webSearchToggle ||
      mode === 'deep_research' ||
      (!isCompanionChat && mode === 'standard' && (intent === 'research' || asksForCurrentInfo)));

  if (needsWebSearch && !hasImageAttachment) {
    routingProfile = 'helium-research';
  }

  const needsDocuments =
    hasDocumentAttachment ||
    (!isCompanionChat &&
      mode !== 'instant' &&
      !artifactFormat &&
      !isLogoRequest &&
      !isRasterImageRequest &&
      mentionsDocuments);
  if (needsDocuments && !hasImageAttachment) {
    routingProfile = 'helium-knowledge';
  }

  const needsMemory =
    memoryEnabled &&
    !memorySaveText &&
    (isCompanionChat || mentionsMemory || mode === 'deep_research');

  const needsToolLoop =
    !memorySaveText &&
    !artifactFormat &&
    !isLogoRequest &&
    !isDiagramRequest &&
    !isRasterImageRequest &&
    !isImageEditRequest &&
    (isChartRequest || (!isCompanionChat && mode !== 'instant' && !isGreeting && needsChartOrDateOrAnalysis));

  const fastPath =
    !needsWebSearch &&
    !needsDocuments &&
    !needsToolLoop &&
    !artifactFormat &&
    !isLogoRequest &&
    !isDiagramRequest &&
    !isRasterImageRequest &&
    !isImageEditRequest &&
    !memorySaveText &&
    (isCompanionChat || mode === 'instant' || isSimpleDefinitionOrExplain || Boolean(directMathExpr) || isGreeting);

  return {
    language,
    intent: isCompanionChat && intent === 'general' ? (isPoetryRequest ? 'poetry' : 'companion') : intent,
    routingProfile: isCompanionChat && !artifactFormat && !isRasterImageRequest && !isLogoRequest && !isDiagramRequest && !needsWebSearch && !hasImageAttachment && !directMathExpr && !isChartRequest ? 'helium-companion' : routingProfile,
    fastPath,
    needsWebSearch,
    needsDocuments,
    needsMemory,
    needsToolLoop,
    directMathExpr,
    artifactFormat,
    memorySaveText,
    isPoetryRequest,
  };
}

export function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|h1|h2|h3|h4|h5|h6|li|tr|br)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
}

export function sanitizeCsvCell(value: string): string {
  const s = value.replace(/\r?\n/g, ' ');
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}
