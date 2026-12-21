export type ViewId =
  | 'chat'
  | 'developer'
  | 'companion'
  | 'research'
  | 'images'
  | 'documents'
  | 'voice'
  | 'projects'
  | 'memory'
  | 'admin'
  | 'settings'
  | 'install';

export type ReasoningMode = 'instant' | 'standard' | 'deep_research';

export type ModelAvailability =
  | 'available'
  | 'limited_quota'
  | 'requires_paid_key'
  | 'requires_local_gpu'
  | 'disabled';

export interface ModelInfo {
  id: string;
  label: string;
  displayName?: string;
  role: string;
  description: string;
  provider?: string;
  actualModel?: string;
  capabilities?: string[];
  contextLimit: number;
  streaming?: boolean;
  availability?: ModelAvailability;
  availabilityReason?: string;
  costTier?: 'free' | 'paid' | 'local';
  timeoutMs?: number;
  hardwareRequirements?: string;
  fallbackId?: string | null;
  enabled?: boolean;
  supportsVision: boolean;
  supportsSearch: boolean;
  tier: 'auto' | 'standard' | 'lightweight' | 'reasoning' | 'specialist';
}

export type ArtifactKind =
  | 'pdf'
  | 'docx'
  | 'xlsx'
  | 'pptx'
  | 'csv'
  | 'txt'
  | 'md'
  | 'json'
  | 'html'
  | 'zip'
  | 'svg'
  | 'image';

export interface ArtifactItem {
  id: number;
  kind: ArtifactKind;
  filename: string;
  title: string;
  mimeType: string;
  fileSize: number;
  downloadUrl: string;
  previewUrl?: string;
  previewText?: string | null;
  metadata?: {
    isVectorAlternative?: boolean;
    note?: string;
    sheetNames?: string[];
    slideCount?: number;
    rowCount?: number;
    sectionCount?: number;
    fileCount?: number;
    fileList?: string[];
    aspectRatio?: string;
    provider?: string;
    model?: string;
    width?: number;
    height?: number;
    svgMarkup?: string;
    version?: number;
    parentArtifactId?: number | null;
    convertedFrom?: string;
    revisionNote?: string;
    legacyNote?: string;
    topic?: string;
    theme?: {
      accentHex?: string;
      headerBgHex?: string;
      fontFamily?: 'sans' | 'serif';
      layout?: 'portrait' | 'landscape';
      slideStyle?: 'dark' | 'light';
    };
    spec?: unknown;
  } | null;
  createdAt?: string;
}

export interface WorkspaceConfig {
  appName: string;
  logoText: string;
  accentColor: string;
  defaultModel: string;
  defaultTheme: 'dark' | 'light';
  memoryEnabled: boolean;
  webSearchEnabled: boolean;
  voiceEnabled: boolean;
  visionEnabled: boolean;
  models: ModelInfo[];
  imageGenerationAvailable?: boolean;
  imageGenerationNote?: string;
  imageProvider?: string;
}

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  phoneNumber?: string | null;
  emailVerified?: boolean;
  signInProvider?: string | null;
  displayName: string | null;
  photoUrl: string | null;
  role: string;
  isActive: boolean;
}

export interface UserPreferences {
  id: number;
  userId: number;
  theme: 'dark' | 'light';
  preferredLanguage: 'auto' | 'en' | 'ta';
  defaultModel: string;
  defaultMode: ReasoningMode;
  memoryEnabled: boolean;
  voiceName: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
  accentColor: string | null;
}

export interface ProjectItem {
  id: number;
  name: string;
  description: string | null;
  instructions: string | null;
  color: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationItem {
  id: number;
  projectId: number | null;
  title: string;
  mode: ReasoningMode;
  model: string;
  assistantType: 'assistant' | 'developer' | 'research' | 'companion';
  webSearchDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SourceCitation {
  url: string;
  title: string;
  snippet?: string;
  retrievedAt: string;
}

export interface ToolRecord {
  name: string;
  status: 'ok' | 'error';
  summary: string;
  durationMs: number;
}

export interface VerificationReport {
  deterministicMathUsed: boolean;
  dateToolUsed: boolean;
  webSourcesVerified: number;
  documentPassagesUsed: number;
  codeStaticCheckUsed: boolean;
  uncertaintyNoted: boolean;
  checks: string[];
  disclaimer: string;
}

export interface ChartSpec {
  type: 'bar' | 'line' | 'pie';
  title: string;
  xKey: string;
  yKeys: string[];
  data: Array<Record<string, string | number>>;
}

export interface StreamMetrics {
  requestStartTime?: string;
  dbTimeMs?: number;
  providerConnectMs?: number;
  ttftMs?: number | null;
  tokensPerSec?: number | null;
  totalDurationMs?: number;
  toolDurationMs?: number;
  outputChars?: number;
  effectiveModel?: string;
  fastPath?: boolean;
  errorCode?: string;
}

export interface MessageItem {
  id: number;
  conversationId: number;
  role: 'user' | 'assistant';
  content: string;
  status: 'completed' | 'interrupted' | 'error' | 'streaming';
  model?: string | null;
  mode?: string | null;
  language?: string | null;
  intent?: string | null;
  durationMs?: number | null;
  verificationJson?: VerificationReport | null;
  progressStepsJson?: string[] | null;
  sourcesJson?: SourceCitation[] | null;
  chartDataJson?: ChartSpec[] | null;
  toolCallsJson?: ToolRecord[] | null;
  artifactsJson?: ArtifactItem[] | null;
  attachmentMetaJson?: { type: string; name?: string; mimeType?: string; documentIds?: number[] } | null;
  feedback?: 'up' | 'down' | null;
  errorCode?: string | null;
  suggestModelSwitch?: boolean;
  routingProfile?: string | null;
  metrics?: StreamMetrics | null;
  createdAt: string;
}

export interface MemoryItem {
  id: number;
  category:
    | 'preference'
    | 'language'
    | 'project'
    | 'decision'
    | 'fact'
    | 'nickname'
    | 'hobby'
    | 'song'
    | 'poetry'
    | 'date'
    | 'personal';
  content: string;
  source: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type CompanionPersonalityId =
  | 'girlfriend'
  | 'boyfriend'
  | 'best_friend'
  | 'friendly'
  | 'emotional_support'
  | 'romantic_poet'
  | 'custom';

export type CompanionGalleryCategory =
  | 'her_photos'
  | 'romantic'
  | 'glamour'
  | 'mature_romantic'
  | 'family_photos'
  | 'nature'
  | 'shared_images'
  | 'voice_messages'
  | 'songs'
  | 'shared_songs'
  | 'original_songs'
  | 'favorite_songs'
  | 'recently_played';

export type CompanionVoiceMode = 'text_and_voice' | 'voice_only' | 'text_only';

export type CompanionVoiceTone =
  | 'cute_sweet'
  | 'warm_romantic'
  | 'playful_smiling'
  | 'soft_gentle';

export interface CompanionVoiceSettings {
  voiceSpeed: number;
  voicePitch: number;
  voiceLanguage: 'auto' | 'en-US' | 'ta-IN';
  voiceMode: CompanionVoiceMode;
  autoVoiceReply: boolean;
  voiceTone: CompanionVoiceTone;
}

export interface CompanionPersonalitySettings {
  romance: number;
  playfulness: number;
  caring: number;
  humor: number;
  emoji: number;
}

export interface CompanionSongTrack {
  id: string;
  galleryItemId?: number;
  title: string;
  artist: string;
  album: string;
  musicDirector?: string | null;
  artworkUrl: string | null;
  previewUrl: string | null;
  appleMusicUrl: string | null;
  youtubeUrl: string;
  spotifyUrl: string;
  durationSec: number | null;
  releaseYear?: string | null;
  mood?: string | null;
  isOriginal?: boolean;
  isFavorite?: boolean;
  lyrics?: string | null;
  attribution?: string | null;
  lastPlayedAt?: string | null;
}

export type CompanionFamilyRelation =
  | 'mother'
  | 'father'
  | 'brother'
  | 'sister'
  | 'grandparent'
  | 'friend'
  | 'home';

export interface CompanionProfile {
  id: number;
  userId: number;
  companionName: string;
  characterAge: number;
  gender: string;
  birthday: string;
  hometown: string;
  familyBackground: string;
  fictionalBiography: string;
  hobbies: string;
  favoriteThings: string;
  nicknamePreference: string;
  appearanceDescription: string;
  personalityType: CompanionPersonalityId;
  avatarUrl: string;
  preferredLanguage: 'auto' | 'en' | 'ta' | 'tanglish';
  voiceId: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
  conversationStyle: 'gentle' | 'warm' | 'playful' | 'poetic';
  romanticStyle: 'sweet_caring' | 'playful_flirty' | 'poetic_soulful' | 'mature_romantic';
  playfulnessLevel: 'low' | 'medium' | 'high';
  humorLevel: 'low' | 'medium' | 'high';
  emojiLevel: 'none' | 'low' | 'medium' | 'high';
  responseLength: 'short' | 'balanced' | 'expressive';
  customInstructions: string;
  memoryEnabled: boolean;
  autoPlayVoice: boolean;
  matureModeEnabled: boolean;
  ageVerified: boolean;
  ageVerifiedAt: string | null;
  galleryPrivate: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CompanionFamilyMember {
  id: number;
  companionId: number;
  userId: number;
  relation: CompanionFamilyRelation;
  name: string;
  age: number | null;
  description: string;
  appearanceNotes: string;
  referenceMediaId: number | null;
  referenceUrl?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CompanionCharacterMemory {
  id: number;
  companionId: number;
  userId: number;
  category: 'family' | 'hobby' | 'favorite' | 'story' | 'appearance' | 'date';
  content: string;
  source: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CompanionGalleryItem {
  id: number;
  companionId: number;
  userId: number;
  conversationId: number | null;
  messageId: number | null;
  category: CompanionGalleryCategory;
  mediaType: 'image' | 'audio';
  title: string;
  caption: string;
  prompt: string | null;
  source: 'generated' | 'uploaded' | 'search' | 'tts' | 'song' | 'shared_song' | 'reference';
  provider: string;
  mimeType: string;
  fileSize: number;
  fileUrl: string;
  externalUrl?: string | null;
  songMeta?: CompanionSongTrack | null;
  attribution: string | null;
  durationSec: number | null;
  isFavorite: boolean;
  isFictional: boolean;
  isReference: boolean;
  referenceRole: string | null;
  createdAt: string;
}

export interface CompanionMediaAttachment {
  type: 'companion_media';
  mediaType: 'image' | 'audio' | 'gallery' | 'song';
  items: CompanionGalleryItem[];
  songs?: CompanionSongTrack[];
  note?: string;
  fallbackReadAloudText?: string;
  musicUnavailable?: boolean;
}

export interface MusicProviderStatus {
  available: boolean;
  provider: string;
  model: string;
  note: string;
}

export interface CompanionPersonalityMeta {
  id: CompanionPersonalityId;
  label: string;
  shortLabel: string;
  description: string;
  defaultName: string;
  defaultStyle: 'gentle' | 'warm' | 'playful' | 'poetic';
  defaultVoice: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
  isRomantic: boolean;
}

export interface CompanionVoiceMeta {
  id: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
  label: string;
  gender: 'Female' | 'Male';
  tone: string;
  languages: string;
}

export interface CompanionPresetAvatar {
  id: string;
  label: string;
  from: string;
  to: string;
  glyph: 'spark' | 'heart' | 'moon' | 'lotus' | 'star' | 'wave';
}

export interface CompanionAvatarItem {
  id: number;
  avatarUrl: string;
  source: 'preset' | 'upload' | 'generated';
  mimeType: string | null;
  createdAt: string;
}

export interface DocumentItem {
  id: number;
  projectId: number | null;
  filename: string;
  mimeType: string;
  fileSize: number;
  charCount: number;
  chunkCount: number;
  status: string;
  summary: string | null;
  createdAt: string;
}

export interface DocumentChunkItem {
  id: number;
  chunkIndex: number;
  pageRef: string | null;
  tokenEstimate: number;
  content: string;
}

export interface VoiceHistoryItem {
  id: number;
  direction: 'stt' | 'tts';
  language: string;
  transcript: string;
  voiceName: string | null;
  durationMs: number | null;
  createdAt: string;
}

export interface SearchHistoryItem {
  id: number;
  query: string;
  resultCount: number;
  sourcesJson: SourceCitation[] | null;
  durationMs: number | null;
  status: string;
  createdAt: string;
}
