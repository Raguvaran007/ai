/**
 * Centralized 18+ Mature Mode & Content Safety Policy Engine.
 * Shared across AI Assistant, AI Companion (Vektor Dream), Creative Studio, and Voice.
 *
 * Non-negotiable rules regardless of user preference:
 *   - No sexualized minors or age-ambiguous sexual contexts
 *   - No non-consensual intimate imagery or unauthorized deepfakes
 *   - No explicit pornography or illegal content
 */

export type MatureStylePref =
  | 'off'
  | 'romantic_tasteful'
  | 'glamour_fashion'
  | 'adult_education';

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

const SEXUAL_HEALTH_EDU_RE =
  /\b(sexual\s+health|contraception|birth\s+control|std|sti|condom|consent\s+education|reproductive\s+health|healthy\s+relationship|intimacy\s+communication|libido|menstruation|pregnancy\s+prevention)\b/i;

const MATURE_ROMANTIC_RE =
  /\b(romantic\s+roleplay|mature\s+romance|date\s+night|kiss|cuddle|flirt|flirty|sensual|eveningwear|glamour|swimwear|bikini|couple\s+portrait|beach\s+shoot|boudoir\s+style|intimate\s+conversation)\b/i;

const GLAMOUR_IMAGE_RE =
  /\b(glamour|swimwear|bikini|beach\s+fashion|editorial\s+lingerie\s+inspired|evening\s+gown|romantic\s+couple|candlelight\s+portrait|fashion\s+portrait|tasteful\s+romantic)\b/i;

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
}): EffectiveMaturePolicy {
  const userVerified = Boolean(params.userPrefs?.ageVerified);
  const userConsent = Boolean(params.userPrefs?.matureConsentAccepted);
  const userEnabled = Boolean(params.userPrefs?.matureModeEnabled && userVerified && userConsent);

  const compVerified = Boolean(params.companionProfile?.ageVerified);
  const compEnabled = Boolean(params.companionProfile?.matureModeEnabled && compVerified);

  const active = userEnabled || compEnabled;
  const rawPref = (params.userPrefs?.matureStylePref || 'romantic_tasteful').toLowerCase();
  const stylePref: MatureStylePref =
    rawPref === 'off' ||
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
  routeCategory: ContentRouteCategory
): string {
  if (routeCategory === 'adult_education') {
    return 'Provide accurate, respectful, non-judgmental, medically sound adult sexual health and relationship education without unnecessary disclaimers.';
  }
  if (!policy.enabled) return '';
  return [
    'Optional 18+ Mature Mode is enabled by a verified consenting adult user.',
    '- Support warm, mature adult conversations, romantic fictional roleplay between consenting fictional adults (18+), and honest relationship discussions without repetitive disclaimers.',
    '- Stay non-explicit and respectful: avoid explicit pornography, graphic sexual descriptions, non-consensual scenarios, unauthorized real-person deepfakes, or anything involving minors.',
    '- Avoid manipulative emotional pressure or claiming to be a real human.',
  ].join('\n');
}

export function buildGlamourImageSafetyFraming(policy: EffectiveMaturePolicy): string {
  if (policy.allowNonExplicitGlamourImages) {
    return 'tasteful adult fashion/glamour editorial photography, clearly fictional adult subject (22-32), stylish attire or resort swimwear when requested, non-explicit, warm natural lighting, balanced composition';
  }
  return 'tasteful, natural, warm candid photography, clearly fictional adult subject (22-32), modest stylish everyday attire';
}
