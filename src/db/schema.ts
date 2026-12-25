import {
  boolean,
  customType,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
});

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull(),
    displayName: text('display_name'),
    photoUrl: text('photo_url'),
    role: text('role').notNull().default('user'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('users_email_idx').on(table.email)]
);

export const appSettings = pgTable('app_settings', {
  id: serial('id').primaryKey(),
  appName: text('app_name').notNull().default('Vektor'),
  logoText: text('logo_text').notNull().default('V'),
  accentColor: text('accent_color').notNull().default('#8B5CF6'),
  defaultModel: text('default_model').notNull().default('gemini-helium'),
  defaultTheme: text('default_theme').notNull().default('dark'),
  systemInstructions: text('system_instructions')
    .notNull()
    .default(
      'You are an independent, helpful, accurate AI assistant. Support both English and Tamil seamlessly. Use deterministic tools for calculations, cite sources when web search is used, and clearly state uncertainty when evidence is incomplete.'
    ),
  memoryEnabled: boolean('memory_enabled').notNull().default(true),
  webSearchEnabled: boolean('web_search_enabled').notNull().default(true),
  voiceEnabled: boolean('voice_enabled').notNull().default(true),
  visionEnabled: boolean('vision_enabled').notNull().default(true),
  maxContextMessages: integer('max_context_messages').notNull().default(24),
  maxRequestsPerMinute: integer('max_requests_per_minute').notNull().default(30),
  updatedBy: integer('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const userPreferences = pgTable('user_preferences', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  theme: text('theme').notNull().default('dark'),
  preferredLanguage: text('preferred_language').notNull().default('auto'),
  defaultModel: text('default_model').notNull().default('gemini-helium'),
  defaultMode: text('default_mode').notNull().default('standard'),
  memoryEnabled: boolean('memory_enabled').notNull().default(true),
  voiceName: text('voice_name').notNull().default('Kore'),
  accentColor: text('accent_color'),
  matureModeEnabled: boolean('mature_mode_enabled').notNull().default(false),
  ageVerified: boolean('age_verified').notNull().default(false),
  ageVerifiedAt: timestamp('age_verified_at'),
  matureConsentAccepted: boolean('mature_consent_accepted').notNull().default(false),
  matureStylePref: text('mature_style_pref').notNull().default('romantic_tasteful'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const projects = pgTable(
  'projects',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    description: text('description').default(''),
    instructions: text('instructions').default(''),
    color: text('color').default('#8B5CF6'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('projects_user_idx').on(table.userId)]
);

export const conversations = pgTable(
  'conversations',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    projectId: integer('project_id').references(() => projects.id, { onDelete: 'set null' }),
    title: text('title').notNull().default('New conversation'),
    mode: text('mode').notNull().default('standard'),
    model: text('model').notNull().default('gemini-helium'),
    assistantType: text('assistant_type').notNull().default('assistant'),
    webSearchDefault: boolean('web_search_default').notNull().default(false),
    isArchived: boolean('is_archived').notNull().default(false),
    isPinned: boolean('is_pinned').notNull().default(false),
    summary: text('summary'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('conversations_user_updated_idx').on(table.userId, table.updatedAt)]
);

export const messages = pgTable(
  'messages',
  {
    id: serial('id').primaryKey(),
    conversationId: integer('conversation_id')
      .references(() => conversations.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull(),
    content: text('content').notNull(),
    status: text('status').notNull().default('completed'),
    model: text('model'),
    mode: text('mode'),
    language: text('language'),
    intent: text('intent'),
    durationMs: integer('duration_ms'),
    verificationJson: jsonb('verification_json'),
    progressStepsJson: jsonb('progress_steps_json'),
    sourcesJson: jsonb('sources_json'),
    chartDataJson: jsonb('chart_data_json'),
    toolCallsJson: jsonb('tool_calls_json'),
    artifactsJson: jsonb('artifacts_json'),
    attachmentMetaJson: jsonb('attachment_meta_json'),
    feedback: text('feedback'),
    parentMessageId: integer('parent_message_id'),
    versionNumber: integer('version_number').notNull().default(1),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('messages_conv_created_idx').on(table.conversationId, table.createdAt)]
);

export const userMemories = pgTable(
  'user_memories',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    category: text('category').notNull().default('preference'),
    content: text('content').notNull(),
    source: text('source').notNull().default('manual'),
    embedding: jsonb('embedding'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('user_memories_user_idx').on(table.userId)]
);

export const documents = pgTable(
  'documents',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    projectId: integer('project_id').references(() => projects.id, { onDelete: 'set null' }),
    filename: text('filename').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSize: integer('file_size').notNull(),
    charCount: integer('char_count').notNull().default(0),
    chunkCount: integer('chunk_count').notNull().default(0),
    status: text('status').notNull().default('ready'),
    summary: text('summary'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('documents_user_idx').on(table.userId)]
);

export const documentChunks = pgTable(
  'document_chunks',
  {
    id: serial('id').primaryKey(),
    documentId: integer('document_id')
      .references(() => documents.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    chunkIndex: integer('chunk_index').notNull(),
    content: text('content').notNull(),
    tokenEstimate: integer('token_estimate').notNull().default(0),
    embedding: jsonb('embedding'),
    pageRef: text('page_ref').default('Section 1'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('doc_chunks_doc_idx').on(table.documentId)]
);

export const webSearchHistory = pgTable(
  'web_search_history',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    conversationId: integer('conversation_id').references(() => conversations.id, {
      onDelete: 'set null',
    }),
    query: text('query').notNull(),
    resultCount: integer('result_count').notNull().default(0),
    sourcesJson: jsonb('sources_json'),
    durationMs: integer('duration_ms'),
    status: text('status').notNull().default('completed'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('web_search_user_idx').on(table.userId)]
);

export const voiceHistory = pgTable(
  'voice_history',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    conversationId: integer('conversation_id').references(() => conversations.id, {
      onDelete: 'set null',
    }),
    direction: text('direction').notNull(),
    language: text('language').notNull().default('en-US'),
    transcript: text('transcript').notNull(),
    voiceName: text('voice_name'),
    durationMs: integer('duration_ms'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('voice_history_user_idx').on(table.userId)]
);

export const usageLogs = pgTable(
  'usage_logs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    endpoint: text('endpoint').notNull(),
    model: text('model').notNull(),
    mode: text('mode'),
    status: text('status').notNull(),
    durationMs: integer('duration_ms').notNull().default(0),
    toolCount: integer('tool_count').notNull().default(0),
    webSearchUsed: boolean('web_search_used').notNull().default(false),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('usage_logs_created_idx').on(table.createdAt)]
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    userEmail: text('user_email'),
    action: text('action').notNull(),
    resource: text('resource').notNull(),
    details: text('details'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('audit_logs_created_idx').on(table.createdAt)]
);

export const generatedArtifacts = pgTable(
  'generated_artifacts',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    conversationId: integer('conversation_id').references(() => conversations.id, {
      onDelete: 'set null',
    }),
    messageId: integer('message_id').references(() => messages.id, { onDelete: 'set null' }),
    kind: text('kind').notNull(), // pdf | docx | xlsx | pptx | csv | txt | md | json | html | zip | svg | image
    filename: text('filename').notNull(),
    title: text('title').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSize: integer('file_size').notNull().default(0),
    storageKey: text('storage_key').notNull(),
    previewText: text('preview_text'),
    metadataJson: jsonb('metadata_json'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('generated_artifacts_user_idx').on(table.userId, table.createdAt)]
);

export const modelProfileOverrides = pgTable('model_profile_overrides', {
  id: serial('id').primaryKey(),
  profileId: text('profile_id').notNull().unique(),
  enabled: boolean('enabled').notNull().default(true),
  provider: text('provider'),
  actualModel: text('actual_model'),
  fallbackId: text('fallback_id'),
  timeoutMs: integer('timeout_ms'),
  updatedBy: integer('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const companionProfiles = pgTable(
  'companion_profiles',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    companionName: text('companion_name').notNull().default('Nila'),
    characterAge: integer('character_age').notNull().default(23),
    gender: text('gender').notNull().default('Female'),
    birthday: text('birthday').notNull().default('August 18'),
    hometown: text('hometown').notNull().default('Coimbatore'),
    currentLocation: text('current_location').notNull().default('Coimbatore'),
    locationCity: text('location_city').notNull().default('Coimbatore'),
    locationState: text('location_state').notNull().default('Tamil Nadu'),
    locationCountry: text('location_country').notNull().default('India'),
    locationLat: doublePrecision('location_lat'),
    locationLon: doublePrecision('location_lon'),
    locationTimezone: text('location_timezone').notNull().default('Asia/Kolkata'),
    locationUpdatedAt: timestamp('location_updated_at'),
    familyBackground: text('family_background')
      .notNull()
      .default(
        'Mother: Meena (warm homemaker who loves making filter coffee and traditional South Indian food). Father: Kumar (calm, supportive, loves old Ilaiyaraaja songs). Younger brother: Arjun (20, college student, very mischievous and funny).'
      ),
    fictionalBiography: text('fictional_biography')
      .notNull()
      .default(
        'Fictional adult character living in Coimbatore. Loves rainy evenings, golden-hour photography, cooking biryani, late-night playlists, and writing heartfelt Tamil & Tanglish poetry.'
      ),
    hobbies: text('hobbies')
      .notNull()
      .default('Listening to music, photography, cooking, and writing poetry'),
    favoriteThings: text('favorite_things')
      .notNull()
      .default('Favorite color: Pink. Favorite food: Biryani. Loves rain, night sky, filter coffee, and Tamil melodies.'),
    nicknamePreference: text('nickname_preference').notNull().default('da, chellam, kutty'),
    appearanceDescription: text('appearance_description')
      .notNull()
      .default(
        '23-year-old South Indian woman, warm expressive dark eyes, gentle smile, long wavy dark hair, natural radiant skin, graceful everyday style (pastel kurtis, sarees, cozy casual wear), consistent facial features across images.'
      ),
    characterStyle: text('character_style').notNull().default('realistic'),
    bodyType: text('body_type').notNull().default('slim_natural'),
    skinTone: text('skin_tone').notNull().default('warm_medium'),
    eyeColor: text('eye_color').notNull().default('dark_brown'),
    hairstyle: text('hairstyle').notNull().default('long_wavy_dark'),
    defaultOutfit: text('default_outfit').notNull().default('pastel_kurti'),
    personalityType: text('personality_type').notNull().default('girlfriend'),
    relationshipStage: text('relationship_stage').notNull().default('close_friend'),
    relationshipScore: integer('relationship_score').notNull().default(10),
    avatarUrl: text('avatar_url').notNull().default('preset:rose'),
    preferredLanguage: text('preferred_language').notNull().default('tanglish'),
    voiceId: text('voice_id').notNull().default('Kore'),
    conversationStyle: text('conversation_style').notNull().default('warm'),
    romanticStyle: text('romantic_style').notNull().default('sweet_caring'),
    playfulnessLevel: text('playfulness_level').notNull().default('high'),
    humorLevel: text('humor_level').notNull().default('high'),
    emojiLevel: text('emoji_level').notNull().default('medium'),
    responseLength: text('response_length').notNull().default('short'),
    customInstructions: text('custom_instructions').notNull().default(''),
    memoryEnabled: boolean('memory_enabled').notNull().default(true),
    autoPlayVoice: boolean('auto_play_voice').notNull().default(false),
    matureModeEnabled: boolean('mature_mode_enabled').notNull().default(false),
    ageVerified: boolean('age_verified').notNull().default(false),
    ageVerifiedAt: timestamp('age_verified_at'),
    galleryPrivate: boolean('gallery_private').notNull().default(true),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('companion_profiles_user_idx').on(table.userId)]
);

export const companionPreferences = pgTable(
  'companion_preferences',
  {
    id: serial('id').primaryKey(),
    companionId: integer('companion_id')
      .references(() => companionProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    preferenceKey: text('preference_key').notNull(),
    preferenceValue: text('preference_value').notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('companion_prefs_companion_idx').on(table.companionId, table.preferenceKey)]
);

export const companionAvatarHistory = pgTable(
  'companion_avatar_history',
  {
    id: serial('id').primaryKey(),
    companionId: integer('companion_id')
      .references(() => companionProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    avatarUrl: text('avatar_url').notNull(),
    source: text('source').notNull().default('preset'), // preset | upload | generated
    mimeType: text('mime_type'),
    storageKey: text('storage_key'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('companion_avatars_user_idx').on(table.userId, table.companionId)]
);

export const companionFamilyProfiles = pgTable(
  'companion_family_profiles',
  {
    id: serial('id').primaryKey(),
    companionId: integer('companion_id')
      .references(() => companionProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    relation: text('relation').notNull(), // mother | father | brother | sister | grandparent | friend | home
    name: text('name').notNull(),
    age: integer('age'),
    description: text('description').notNull().default(''),
    appearanceNotes: text('appearance_notes').notNull().default(''),
    referenceMediaId: integer('reference_media_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('companion_family_user_idx').on(table.userId, table.companionId)]
);

export const companionCharacterMemories = pgTable(
  'companion_character_memories',
  {
    id: serial('id').primaryKey(),
    companionId: integer('companion_id')
      .references(() => companionProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    category: text('category').notNull().default('story'), // family | hobby | favorite | story | appearance | date
    content: text('content').notNull(),
    source: text('source').notNull().default('manual'), // default | manual | chat
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('companion_char_mem_user_idx').on(table.userId, table.companionId)]
);

export const companionGallery = pgTable(
  'companion_gallery',
  {
    id: serial('id').primaryKey(),
    companionId: integer('companion_id')
      .references(() => companionProfiles.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    conversationId: integer('conversation_id').references(() => conversations.id, {
      onDelete: 'set null',
    }),
    messageId: integer('message_id').references(() => messages.id, { onDelete: 'set null' }),
    // her_photos | romantic | glamour | mature_romantic | family_photos | nature | shared_images | voice_messages | songs
    category: text('category').notNull().default('shared_images'),
    mediaType: text('media_type').notNull().default('image'), // image | audio
    title: text('title').notNull(),
    caption: text('caption').notNull().default(''),
    prompt: text('prompt'),
    source: text('source').notNull().default('uploaded'), // generated | uploaded | search | tts | song | reference
    provider: text('provider').notNull().default('user'),
    mimeType: text('mime_type').notNull().default('image/png'),
    fileSize: integer('file_size').notNull().default(0),
    storageKey: text('storage_key'),
    externalUrl: text('external_url'),
    attribution: text('attribution'),
    durationSec: integer('duration_sec'),
    isFavorite: boolean('is_favorite').notNull().default(false),
    isFictional: boolean('is_fictional').notNull().default(true),
    isReference: boolean('is_reference').notNull().default(false),
    referenceRole: text('reference_role'), // companion | mother | father | brother | sister | grandparent | friend | home
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('companion_gallery_user_cat_idx').on(table.userId, table.category, table.createdAt),
  ]
);

export const companionGalleryBlobs = pgTable(
  'companion_gallery_blobs',
  {
    storageKey: text('storage_key').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    mimeType: text('mime_type').notNull(),
    byteSize: integer('byte_size').notNull(),
    data: bytea('data').notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('companion_gallery_blobs_user_idx').on(table.userId)]
);

export const userTasks = pgTable(
  'user_tasks',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    category: text('category').notNull().default('reminder'), // reminder | task | report | automation
    schedule: text('schedule').notNull().default('once'), // once | daily | weekly | monthly
    dueAt: timestamp('due_at'),
    status: text('status').notNull().default('active'), // active | paused | completed
    lastRunAt: timestamp('last_run_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('user_tasks_user_idx').on(table.userId, table.status)]
);

