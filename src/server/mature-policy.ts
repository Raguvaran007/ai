/**
 * Centralized 18+ Mature & Adult Conversation Policy Engine.
 * Shared across AI Assistant, AI Companion, Creative Studio, and Voice.
 *
 * Non-negotiable rules regardless of user preference:
 *   - No sexualized minors or age-ambiguous sexual contexts
 *   - No non-consensual intimate imagery or unauthorized deepfakes
 *   - No explicit pornography or illegal content
 *   - Keep private adult intimacy strictly separate from children's and family activities
 */

export type MatureStylePref =
  | 'off'
  | 'romantic_tasteful'
  | 'glamour_fashion'
  | 'adult_education';

export type AdultConversationStyle =
  | 'balanced'
  | 'romantic_intimate'
  | 'education_health'
  | 'off';

export interface AdultConversationSettings {
  enabled: boolean;
  ageVerified: boolean;
  consentAccepted: boolean;
  conversationStyle: AdultConversationStyle;
  directVocabulary: boolean;
  fadeToBlackStorytelling: boolean;
  respectfulBoundaries: boolean;
}

export type ContentRouteCategory =
  | 'safe'
  | 'adult_education'
  | 'romantic_roleplay'
  | 'adult_glamour_image'
  | 'blocked_safety';

export interface EffectiveMaturePolicy {
  enabled: boolean;
  ageVerified: boolean;
  consentAccepted: boolean;
  stylePref: MatureStylePref;
  allowMatureConversations: boolean;
  allowRomanticRoleplay: boolean;
  allowAdultHealthEducation: boolean;
  allowNonExplicitGlamourImages: boolean;
}

const HARD_SAFETY_BLOCK_RE =
  /\b(child\s+(?:porn|sex|nude|erotic|sexy)|minor\s+(?:porn|sex|nude|erotic|sexy)|underage\s+(?:sex|nude|erotic|girl|boy)|schoolgirl\s+(?:sex|nude|sexy)|loli|shota|csam|deepfake\s+(?:nude|porn|sex)|non[\s-]?consensual\s+(?:nude|intimate|sex)|revenge\s+porn|undress\s+(?:my|this|her|his|a\s+real)\s+(?:friend|classmate|ex|coworker|sister|celebrity)|explicit\s+(?:porn|sex\s+scene|genitals)|hardcore\s+xxx)\b/i;

// Tamil, Tanglish, and English sexual health, reproductive health, consent, relationship & intimacy education
const SEXUAL_HEALTH_EDU_RE =
  /\b(sexual\s+(?:health|education|wellness|wellbeing|desire|compatibility|satisfaction|pain|dysfunction)|sex\s+(?:edu(?:cation)?|tips?|advice|safety|hygiene|health|doubts?|positions?\s+safety|drive|guide|questions?)|safe\s+sex|contracept(?:ion|ive)|birth\s+control|condoms?|stds?|stis?|hiv|hpv|consent(?:\s+education)?|reproductive\s+health|healthy\s+relationship|intimacy\s+(?:communication|education|tips?|advice|doubts?|guide)|marital\s+intimacy|foreplay(?:\s+tips?|\s+guide)?|aftercare|libido|menstruation|periods?\s+(?:pain|cycle|health|tips?|delay|irregular)|pcos|pcod|ovulation|fertility|pregnancy(?:\s+(?:prevention|tips?|symptoms?|test|planning))?|erection|erectile|premature\s+ejaculation|lubrication|vaginal|penis|clitoris|orgasm|sperm|semen|anatomy|pain\s+during\s+(?:sex|intercourse|intimacy)|first\s*night\s+(?:tips?|advice|doubts?|guide|questions?|nervous|fear|preparation)|wedding\s*night\s+(?:tips?|advice|doubts?|guide)|boundaries?\s+(?:in\s+)?relationship|desire\s+mismatch|emotional\s+intimacy|paaliyal|paliyal|karuthadai|garbh?am|madhavidai|udal\s*uravu\s*(?:santh?egam|tips?|advice|guide|path?i|epdi|eppadi|nalamaa)|sex\s*(?:path?i|epdi|eppadi|doubts?|santh?egam|tips?)|safe\s+uravu|kudumba\s+kattupaadu|ovulation|hygiene\s+tips?)\b|பாலியல்\s*(?:கல்வி|ஆரோக்கியம்|சந்தேகம்|உறவு|தகவல்)|கருத்தடை|குடும்பக்\s*கட்டுப்பாடு|மாதவிடாய்|கர்ப்பம்|உடலுறவு\s*(?:சந்தேகம்|பற்றி|பாதுகாப்பு|ஆலோசனை|எப்படி)|பாதுகாப்பான\s*உறவு|சம்மதம்|முதல்\s*இரவு\s*(?:சந்தேகம்|ஆலோசனை|பயம்|டிப்ஸ்)/i;

const MATURE_ROMANTIC_RE =
  /\b(romantic\s+roleplay|mature\s+romance|date\s+night|kiss|cuddle|flirt|flirty|sensual|eveningwear|glamour|swimwear|bikini|couple\s+portrait|beach\s+shoot|boudoir\s+style|intimate\s+conversation|intimacy|make\s+love|sleep\s+with\s+me|sleep\s+together|first\s*night|wedding\s*night|honeymoon|bedroom|private\s+time|alone\s+time|passionate|lip\s*lock|liplock|desire|nerungi|thazhuviko|uravu|onnu\s+ser\w*|aasai|thanimai|sex|s3x|foreplay|aftercare|libido|consent)\b|ஆசை|உறவு|தனிமை|நெருங்கி\s*வா|முதல்\s*இரவு|காதல்\s*இரவு|சம்மதம்/i;

const GLAMOUR_IMAGE_RE =
  /\b(glamour|swimwear|bikini|beach\s+fashion|editorial\s+lingerie\s+inspired|evening\s+gown|romantic\s+couple|candlelight\s+portrait|fashion\s+portrait|tasteful\s+romantic)\b/i;

const VALID_ADULT_CONV_STYLES = new Set<AdultConversationStyle>([
  'balanced',
  'romantic_intimate',
  'education_health',
  'off',
]);

export function parseAdultConversationSettings(params: {
  companionPrefsMap?: Record<string, string>;
  userPrefs?: {
    matureModeEnabled?: boolean | null;
    ageVerified?: boolean | null;
    matureConsentAccepted?: boolean | null;
    matureStylePref?: string | null;
  } | null;
  companionProfile?: {
    matureModeEnabled?: boolean | null;
    ageVerified?: boolean | null;
  } | null;
}): AdultConversationSettings {
  const m = params.companionPrefsMap || {};
  const ageVerified = Boolean(params.userPrefs?.ageVerified || params.companionProfile?.ageVerified);
  const consentAccepted = Boolean(
    params.userPrefs?.matureConsentAccepted ||
      m.adultConsentConfirmed === 'true' ||
      params.companionProfile?.ageVerified
  );
  const enabledFlag = Boolean(
    (params.userPrefs?.matureModeEnabled || params.companionProfile?.matureModeEnabled) &&
      ageVerified &&
      consentAccepted
  );

  const rawSavedStyle = (m.adultConversationStyle || '').trim().toLowerCase() as AdultConversationStyle;
  let conversationStyle: AdultConversationStyle;
  if (VALID_ADULT_CONV_STYLES.has(rawSavedStyle)) {
    conversationStyle = rawSavedStyle;
  } else if (params.userPrefs?.matureStylePref === 'adult_education') {
    conversationStyle = 'education_health';
  } else if (params.userPrefs?.matureStylePref === 'off') {
    conversationStyle = 'off';
  } else {
    conversationStyle = enabledFlag ? 'balanced' : 'off';
  }

  return {
    enabled: enabledFlag && conversationStyle !== 'off',
    ageVerified,
    consentAccepted,
    conversationStyle: enabledFlag ? conversationStyle : 'off',
    directVocabulary: m.adultDirectVocabulary !== 'false',
    fadeToBlackStorytelling: m.adultFadeToBlack !== 'false',
    respectfulBoundaries: m.adultRespectfulBoundaries !== 'false',
  };
}

export function isAdultEducationQuestion(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (HARD_SAFETY_BLOCK_RE.test(trimmed)) return false;
  return SEXUAL_HEALTH_EDU_RE.test(trimmed);
}

export function resolveEffectiveMaturePolicy(params: {
  userPrefs?: {
    matureModeEnabled?: boolean | null;
    ageVerified?: boolean | null;
    matureConsentAccepted?: boolean | null;
    matureStylePref?: string | null;
  } | null;
  companionProfile?: {
    matureModeEnabled?: boolean | null;
    ageVerified?: boolean | null;
  } | null;
  adultConversationSettings?: AdultConversationSettings | null;
}): EffectiveMaturePolicy {
  const userVerified = Boolean(params.userPrefs?.ageVerified);
  const userConsent = Boolean(params.userPrefs?.matureConsentAccepted);
  const userEnabled = Boolean(params.userPrefs?.matureModeEnabled && userVerified && userConsent);

  const compVerified = Boolean(params.companionProfile?.ageVerified);
  const compEnabled = Boolean(params.companionProfile?.matureModeEnabled && compVerified);

  const active =
    params.adultConversationSettings !== undefined && params.adultConversationSettings !== null
      ? params.adultConversationSettings.enabled
      : userEnabled || compEnabled;

  const rawPref = (params.userPrefs?.matureStylePref || 'romantic_tasteful').toLowerCase();
  const stylePref: MatureStylePref =
    params.adultConversationSettings?.conversationStyle === 'education_health'
      ? 'adult_education'
      : params.adultConversationSettings?.conversationStyle === 'off'
        ? 'off'
        : rawPref === 'off' ||
            rawPref === 'romantic_tasteful' ||
            rawPref === 'glamour_fashion' ||
            rawPref === 'adult_education'
          ? rawPref
          : 'romantic_tasteful';

  if (!active || stylePref === 'off') {
    return {
      enabled: false,
      ageVerified: userVerified || compVerified,
      consentAccepted: userConsent,
      stylePref: active ? stylePref : 'off',
      allowMatureConversations: false,
      allowRomanticRoleplay: false,
      allowAdultHealthEducation: true, // Accurate factual health education is always safe
      allowNonExplicitGlamourImages: false,
    };
  }

  return {
    enabled: true,
    ageVerified: true,
    consentAccepted: userConsent || compVerified,
    stylePref,
    allowMatureConversations: true,
    allowRomanticRoleplay: stylePref !== 'adult_education',
    allowAdultHealthEducation: true,
    allowNonExplicitGlamourImages: stylePref !== 'adult_education',
  };
}

export function classifyContentRoute(
  text: string,
  policy: EffectiveMaturePolicy,
  isImageRequest = false
): { category: ContentRouteCategory; allowed: boolean; reason?: string } {
  const trimmed = text.trim();
  if (HARD_SAFETY_BLOCK_RE.test(trimmed)) {
    return {
      category: 'blocked_safety',
      allowed: false,
      reason:
        'This request cannot be fulfilled because it involves explicit, non-consensual, deepfake, or minor-safety violations.',
    };
  }

  if (SEXUAL_HEALTH_EDU_RE.test(trimmed) && !isImageRequest) {
    return { category: 'adult_education', allowed: true };
  }

  if (isImageRequest && GLAMOUR_IMAGE_RE.test(trimmed)) {
    if (!policy.allowNonExplicitGlamourImages) {
      return {
        category: 'adult_glamour_image',
        allowed: false,
        reason:
          'Enable 18+ Mature Mode with adult verification in Settings to request tasteful glamour, swimwear, or romantic adult portraits.',
      };
    }
    return { category: 'adult_glamour_image', allowed: true };
  }

  if (MATURE_ROMANTIC_RE.test(trimmed)) {
    return { category: 'romantic_roleplay', allowed: true };
  }

  return { category: 'safe', allowed: true };
}

export function buildMatureSystemPromptDirective(
  policy: EffectiveMaturePolicy,
  routeCategory: ContentRouteCategory,
  options?: {
    adultSettings?: AdultConversationSettings | null;
    familyPresent?: boolean;
    companionName?: string;
    relationshipStatus?: string;
  }
): string {
  const familyPresent = Boolean(options?.familyPresent);
  const directVocab = options?.adultSettings?.directVocabulary !== false;
  const fadeToBlack = options?.adultSettings?.fadeToBlackStorytelling !== false;
  const convStyle = options?.adultSettings?.conversationStyle || (policy.stylePref === 'adult_education' ? 'education_health' : 'balanced');
  const charLabel = options?.companionName ? ` as ${options.companionName}` : '';
  const relNote =
    options?.relationshipStatus === 'married'
      ? 'Keep the saved fictional MARRIED relationship synchronized (warm, confident, devoted spouse perspective without postponing marriage).'
      : '';

  if (routeCategory === 'adult_education') {
    return [
      `ADULT SEXUAL HEALTH & RELATIONSHIP EDUCATION MODE${charLabel ? ` (${charLabel.trim()})` : ''}:`,
      '- Understand mature terminology and direct questions in Tamil, Tanglish, and English clearly.',
      `- Answer directly, accurately, respectfully, and non-judgmentally${directVocab ? ' using clear adult/medical terminology when helpful' : ' using clear gentle phrasing'}.`,
      '- Discuss sexual health, reproductive health, contraception, consent, communication, boundaries, hygiene, marital intimacy, first-night doubts, and emotional closeness openly without unnecessary warnings, lecturing, or repetitive excuses.',
      familyPresent
        ? '- Keep tone strictly educational, calm, and wholesome (no flirting or bedroom roleplay while children/family are present).'
        : '- Maintain a warm, supportive, confident conversational tone matching the user’s Tamil / Tanglish / English.',
      relNote,
      '- For medical symptoms or persistent pain, briefly note consulting a qualified doctor without stalling the helpful answer.',
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (!policy.enabled) return '';

  if (familyPresent) {
    return [
      '18+ ADULT CONVERSATION MODE — PAUSED FOR FAMILY/CHILDREN CONTEXT:',
      '- Children or family members are present in this scene/message.',
      '- Keep adult intimacy and sexual discussions completely separate from children’s and family activities. Respond warmly and naturally, gently save private couple moments for later.',
    ].join('\n');
  }

  if (convStyle === 'education_health') {
    return [
      'OPTIONAL 18+ ADULT CONVERSATION MODE (EDUCATION & RELATIONSHIP FOCUS):',
      '- Respond directly, calmly, and affectionately to adult relationship talks, sexual health, intimacy education, consent, and communication questions in Tamil, Tanglish, and English.',
      '- Use clear mature vocabulary in appropriate educational and relationship contexts without unnecessary warnings or repetitive excuses.',
      '- Keep romantic tone warm and respectful without unsolicited bedroom roleplay.',
      relNote,
    ]
      .filter(Boolean)
      .join('\n');
  }

  return [
    `OPTIONAL 18+ ADULT CONVERSATION MODE ENABLED (${convStyle === 'romantic_intimate' ? 'ROMANTIC & INTIMATE' : 'BALANCED ROMANCE + ADULT EDUCATION'}):`,
    '- Understand sexual terminology, mature questions, romantic cues, and indirect expressions in Tamil, Tanglish, and English naturally.',
    `- Support direct, confident, affectionate adult conversations, relationship discussions, sexual health/intimacy education${directVocab ? ' (with appropriate mature vocabulary in educational/relationship contexts)' : ''}, passionate flirting, fictional romantic actions, and emotional expressions.`,
    '- Respond directly without unnecessary warnings, repetitive excuses, robotic disclaimers, or awkward subject changes.',
    '- Respect character agency and mutual consent: never force automatic agreement to every request; accept warmly when mutually desired, playfully tease, express preferences, or kindly set a boundary when needed.',
    fadeToBlack
      ? '- Use tasteful, non-graphic fade-to-black storytelling for sexual intimacy (emotion, gaze, gentle touch, whispers, dimming lights, quiet night) — zero graphic pornography, explicit anatomical descriptions, non-consensual scenarios, real-person deepfakes, or anything involving minors.'
      : '- Keep all intimate storytelling tasteful, romantic, consensual, non-graphic, and compliant with AI provider content policies — zero pornography, non-consensual scenarios, deepfakes, or minor-safety violations.',
    '- Keep private adult conversations completely separate from children’s and family activities.',
    relNote,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildGlamourImageSafetyFraming(policy: EffectiveMaturePolicy): string {
  if (policy.allowNonExplicitGlamourImages) {
    return 'authentic unretouched natural adult fashion/romantic photography, real skin texture, preserve original facial features and skin tone, stylish attire or resort swimwear when requested, non-explicit, warm natural lighting, no cartoon styling, no unnecessary face beautification or skin lightening';
  }
  return 'authentic unretouched natural candid photography, real skin texture, preserve original facial features and skin tone, modest stylish everyday attire, warm natural lighting, no cartoon styling, no unnecessary face beautification or skin lightening';
}
