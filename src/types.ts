export type ViewId =
  | 'chat'
  | 'developer'
  | 'companion'
  | 'research'
  | 'images'
  | 'documents'
  | 'voice'
  | 'projects'
  | 'tasks'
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
    sourcePrompt?: string;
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
  matureModeEnabled?: boolean;
  ageVerified?: boolean;
  ageVerifiedAt?: string | null;
  matureConsentAccepted?: boolean;
  matureStylePref?: 'off' | 'romantic_tasteful' | 'glamour_fashion' | 'adult_education';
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
  isPinned?: boolean;
  isArchived?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TaskItem {
  id: number;
  title: string;
  description: string;
  category: 'reminder' | 'task' | 'report' | 'automation';
  schedule: 'once' | 'daily' | 'weekly' | 'monthly';
  dueAt: string | null;
  status: 'active' | 'paused' | 'completed';
  lastRunAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CanvasFile {
  id: string;
  filename: string;
  language: string;
  content: string;
  history: string[];
  historyIndex: number;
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
  fallbackUsed?: boolean;
  consensusUsed?: boolean;
  consensusModels?: string[];
  complexity?: 'simple' | 'moderate' | 'complex';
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

export type CompanionVoiceMode = 'text_and_voice' | 'voice_only' | 'text_only' | 'match_user';

export type CompanionVoiceDuration = 'short' | 'standard' | 'extended';

export type CompanionAudioIntent =
  | 'NORMAL_CHAT'
  | 'VOICE_MESSAGE'
  | 'ORIGINAL_SONG'
  | 'EXISTING_SONG'
  | 'LIVE_VOICE'
  | 'AUDIO_TRANSCRIPTION';

export type CompanionVoiceTone =
  | 'cute_sweet'
  | 'warm_romantic'
  | 'playful_smiling'
  | 'soft_gentle';

export type VoicePersonalityPreset =
  | 'natural'
  | 'sweet'
  | 'romantic'
  | 'caring'
  | 'playful'
  | 'calm'
  | 'professional'
  | 'friendly';

export type VoiceEngineMode = 'auto' | 'live' | 'fallback';

export interface CompanionVoiceSettings {
  voiceSpeed: number;
  voicePitch: number;
  voiceLanguage: 'auto' | 'en-US' | 'ta-IN';
  voiceMode: CompanionVoiceMode;
  autoVoiceReply: boolean;
  voiceTone: CompanionVoiceTone;
  voiceGender?: 'female' | 'male' | 'auto';
  voicePersonality?: VoicePersonalityPreset;
  voiceVolume?: number;
  voiceExpressiveness?: number;
  voiceDuration?: CompanionVoiceDuration;
  voiceAutoListen?: boolean;
  voiceInterruptible?: boolean;
  voiceNoiseReduction?: boolean;
  voiceEchoCancellation?: boolean;
  voiceLiveCaptions?: boolean;
  voiceEngineMode?: VoiceEngineMode;
}

export interface LocationSearchResult {
  name: string;
  city: string;
  state: string;
  country: string;
  latitude: number;
  longitude: number;
  timezone: string;
  displayName: string;
}

export interface WeatherForecastDay {
  date: string;
  dayLabel: string;
  weatherCode: number;
  condition: string;
  icon: 'sun' | 'cloud-sun' | 'cloud' | 'fog' | 'rain' | 'storm' | 'snow';
  tempMax: number;
  tempMin: number;
  rainProbability: number | null;
  sunrise: string | null;
  sunset: string | null;
}

export interface CompanionWeatherSnapshot {
  ok: boolean;
  city: string;
  state: string;
  country: string;
  latitude: number;
  longitude: number;
  timezone: string;
  localDate: string;
  localTime: string;
  season: string;
  temperature: number;
  feelsLike: number;
  weatherCode: number;
  condition: string;
  icon: 'sun' | 'cloud-sun' | 'cloud' | 'fog' | 'rain' | 'storm' | 'snow';
  humidity: number;
  windSpeed: number;
  precipitation: number;
  rainProbability: number | null;
  isDay: boolean;
  sunrise: string | null;
  sunset: string | null;
  forecast: WeatherForecastDay[];
  retrievedAt: string;
  cached?: boolean;
  error?: string;
}

export interface CompanionPersonalitySettings {
  romance: number;
  playfulness: number;
  caring: number;
  humor: number;
  emoji: number;
  galleryOnly: boolean;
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
  currentLocation?: string;
  locationCity?: string;
  locationState?: string;
  locationCountry?: string;
  locationLat?: number | null;
  locationLon?: number | null;
  locationTimezone?: string;
  locationUpdatedAt?: string | null;
  familyBackground: string;
  fictionalBiography: string;
  hobbies: string;
  favoriteThings: string;
  nicknamePreference: string;
  appearanceDescription: string;
  characterStyle?: 'realistic' | 'anime' | 'cinematic' | 'traditional' | '3d' | 'fantasy';
  bodyType?: string;
  skinTone?: string;
  eyeColor?: string;
  hairstyle?: string;
  defaultOutfit?: string;
  personalityType: CompanionPersonalityId;
  relationshipStage?:
    | 'new_match'
    | 'friend'
    | 'close_friend'
    | 'dating'
    | 'engaged'
    | 'married'
    | 'romantic_partner'
    | 'devoted_partner';
  relationshipScore?: number;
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

export type WorldRelationshipStatus = 'friend' | 'dating' | 'engaged' | 'married';

export interface CompanionWorldChild {
  id: string;
  name: string;
  gender: 'girl' | 'boy' | 'child';
  birthday: string;
  age: number;
  stage:
    | 'preschool'
    | 'lkg'
    | 'ukg'
    | 'primary'
    | 'middle'
    | 'high'
    | 'higher_secondary'
    | 'college'
    | 'career';
  schoolName: string;
  classSection: string;
  subjects: string;
  teacherNotes: string;
  goals: string;
}

export interface CompanionWorldTimelineEvent {
  id: string;
  date: string;
  category:
    | 'marriage'
    | 'romance'
    | 'family'
    | 'child'
    | 'education'
    | 'career'
    | 'home'
    | 'travel'
    | 'celebration'
    | 'milestone';
  title: string;
  details: string;
  createdAt: string;
}

export interface CompanionWorld {
  id: string;
  name: string;
  description: string;
  relationshipStatus: WorldRelationshipStatus;
  weddingDate: string;
  anniversary: string;
  spouseName: string;
  honeymoonNotes: string;
  romanceMode:
    | 'cute'
    | 'deep'
    | 'dark'
    | 'passionate'
    | 'midnight'
    | 'bold'
    | 'poetic'
    | 'shy'
    | 'married'
    | 'honeymoon';
  childrenPresent: boolean;
  homeSummary: string;
  homeSetting: string;
  location: string;
  activeOutfit: string;
  wardrobeItems: string[];
  vehicle: string;
  currentScene: string;
  currentDateScenario: string;
  storyArcNote: string;
  education: string;
  occupation: string;
  workplace: string;
  workingHours: string;
  dailyRoutineNote: string;
  monthlyBudgetNote: string;
  savingsGoal: string;
  romanticMemories: string;
  travelPlan: string;
  upcomingCelebration: string;
  futurePlans: string;
  wellnessNote: string;
  socialCircleNote: string;
  children: CompanionWorldChild[];
  timeline: CompanionWorldTimelineEvent[];
  simulationMode: 'realtime' | 'accelerated' | 'manual' | 'paused';
  autoMediaFrequency: 'off' | 'occasionally' | 'frequently' | 'major_events';
  version: number;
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
  mediaType: 'image' | 'audio' | 'video';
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
  tags?: string[];
  isAvailable?: boolean;
  archiveName?: string | null;
  createdAt: string;
}

export interface GalleryStatsSummary {
  totalCount: number;
  usableCount: number;
  missingCount: number;
  totalBytes: number;
  quotaBytes: number;
  categoryCounts: Record<string, number>;
  mediaTypeCounts: Record<string, number>;
  zipCollections: Array<{ name: string; count: number; usableCount: number; missingCount: number }>;
}

export interface ReplySnippet {
  id: number;
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatWallpaperSettings {
  enabled: boolean;
  hasImage: boolean;
  scale: number;
  posX: number;
  posY: number;
  blur: number;
  dim: number;
  updatedAt?: string;
}

export interface CompanionMediaAttachment {
  type: 'companion_media';
  mediaType: 'image' | 'video' | 'audio' | 'gallery' | 'song';
  items: CompanionGalleryItem[];
  songs?: CompanionSongTrack[];
  note?: string;
  fallbackReadAloudText?: string;
  musicUnavailable?: boolean;
  actionType?: string;
  reaction?: string | null;
  replyTo?: ReplySnippet | null;
}

export interface CompanionWeatherAttachment {
  type: 'companion_weather';
  weather: CompanionWeatherSnapshot;
  locationChanged?: boolean;
  previousCity?: string;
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
