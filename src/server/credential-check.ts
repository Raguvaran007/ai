/**
 * Validates that runtime/vault API credentials look structurally plausible
 * before treating a provider as configured or sending live HTTP requests.
 * Rejects common host/placeholder values like "true", "false", "100", "null", etc.
 */

export type CredentialKind =
  | 'cloudflare_account'
  | 'cloudflare_token'
  | 'hf'
  | 'together'
  | 'api_key';

const PLACEHOLDER_RE =
  /^(true|false|yes|no|on|off|null|undefined|none|nan|nil|n\/a|na|tbd|todo|test|demo|sample|example|placeholder|changeme|change_me|default|secret|token|key|api_key|apikey|dummy|fake|invalid|\d+)$/i;

const TEMPLATE_RE = /^(<.*>|your[_-].*|replace[_-].*|enter[_-].*|paste[_-].*)$/i;
const REPEATED_CHAR_RE = /^(.)\1{5,}$/;
const CLOUDFLARE_ACCOUNT_ID_RE = /^[a-f0-9]{32}$/i;
const HF_TOKEN_RE = /^hf_[A-Za-z0-9_-]{12,}$/;

export function isPlausibleCredentialValue(
  raw: string | undefined | null,
  kind: CredentialKind = 'api_key'
): boolean {
  if (typeof raw !== 'string') return false;
  const val = raw.trim();
  if (!val) return false;
  if (/\s/.test(val)) return false;
  if (PLACEHOLDER_RE.test(val) || TEMPLATE_RE.test(val) || REPEATED_CHAR_RE.test(val)) {
    return false;
  }

  switch (kind) {
    case 'cloudflare_account':
      return CLOUDFLARE_ACCOUNT_ID_RE.test(val);
    case 'hf':
      return HF_TOKEN_RE.test(val);
    case 'cloudflare_token':
    case 'together':
      return val.length >= 20;
    case 'api_key':
    default:
      return val.length >= 12;
  }
}

export function getCredentialKindForKeyName(keyName: string): CredentialKind {
  switch (keyName) {
    case 'CLOUDFLARE_ACCOUNT_ID':
      return 'cloudflare_account';
    case 'CLOUDFLARE_API_TOKEN':
      return 'cloudflare_token';
    case 'HF_TOKEN':
    case 'HUGGINGFACE_API_KEY':
    case 'HUGGING_FACE_HUB_TOKEN':
      return 'hf';
    case 'TOGETHER_API_KEY':
      return 'together';
    default:
      return 'api_key';
  }
}

export function getCredentialFormatHint(keyName: string): string {
  switch (keyName) {
    case 'CLOUDFLARE_ACCOUNT_ID':
      return 'CLOUDFLARE_ACCOUNT_ID must be a 32-character hexadecimal Cloudflare Account ID.';
    case 'HF_TOKEN':
    case 'HUGGINGFACE_API_KEY':
    case 'HUGGING_FACE_HUB_TOKEN':
      return 'Hugging Face tokens must start with "hf_" and contain a valid access token.';
    case 'CLOUDFLARE_API_TOKEN':
      return 'CLOUDFLARE_API_TOKEN must be a valid Cloudflare Workers AI token (at least 20 characters).';
    case 'TOGETHER_API_KEY':
      return 'TOGETHER_API_KEY must be a valid Together AI API key (at least 20 characters).';
    default:
      return `${keyName} does not look like a valid API key (too short or placeholder value).`;
  }
}

export function getValidEnvSecret(name: string, kind?: CredentialKind): string {
  const raw = process.env[name]?.trim() || '';
  const resolvedKind = kind ?? getCredentialKindForKeyName(name);
  return isPlausibleCredentialValue(raw, resolvedKind) ? raw : '';
}

export function getValidHfImageToken(): string {
  return (
    getValidEnvSecret('IMAGE_PROVIDER_API_KEY', 'api_key') ||
    getValidEnvSecret('HF_TOKEN', 'hf') ||
    getValidEnvSecret('HUGGINGFACE_API_KEY', 'hf') ||
    getValidEnvSecret('HUGGING_FACE_HUB_TOKEN', 'hf')
  );
}

export function getValidCloudflareImageCreds(): { accountId: string; apiToken: string } | null {
  const accountId = getValidEnvSecret('CLOUDFLARE_ACCOUNT_ID', 'cloudflare_account');
  const apiToken = getValidEnvSecret('CLOUDFLARE_API_TOKEN', 'cloudflare_token');
  if (!accountId || !apiToken) return null;
  return { accountId, apiToken };
}

export function getValidTogetherApiKey(): string {
  return getValidEnvSecret('TOGETHER_API_KEY', 'together');
}
