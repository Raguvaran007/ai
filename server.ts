import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { createServer as createViteServer } from 'vite';
import multer from 'multer';
import { and, count, desc, eq, ilike, inArray, lt, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from './src/db/index.ts';
import fs from 'node:fs/promises';
import {
  appSettings,
  auditLogs,
  conversations,
  documentChunks,
  documents,
  generatedArtifacts,
  messages,
  projects,
  usageLogs,
  userMemories,
  userPreferences,
  userTasks,
  users,
  voiceHistory,
  webSearchHistory,
} from './src/db/schema.ts';
import {
  getExternalProvidersStatus,
  isPaidLlmProvidersEnabled,
  probeOllamaStatus,
} from './src/server/external-providers.ts';
import {
  getQualitySignalsSnapshot,
  getRecentRoutingDecisions,
  getRouterHealthSnapshot,
  recordUserFeedbackScore,
  testAllConfiguredProviders,
} from './src/server/smart-router.ts';
import {
  getVaultAdminSummary,
  isValidProviderKeyName,
  loadVaultOnStartup,
  removeVaultKey,
  setVaultKey,
  testSingleProvider,
  updateVaultDefaults,
} from './src/server/provider-vault.ts';
import {
  getValidCloudflareImageCreds,
  getValidEnvSecret,
  getValidHfImageToken,
  getValidTogetherApiKey,
} from './src/server/credential-check.ts';
import {
  detectStudioOutputMode,
  detectVectorKindLabel,
  planCreativeImageRequest,
} from './src/server/creative-image.ts';
import { type AuthRequest, requireAdmin, requireAuth } from './src/middleware/auth.ts';
import firebaseConfig from './firebase-applet-config.json';
import { ai, audioAi, classifyAiError, embedTexts } from './src/server/ai-client.ts';
import {
  type ArtifactKind,
  artifactRowToDTO,
  convertExistingArtifact,
  createVectorSvgArtifactFromPrompt,
  generateZipBuffer,
  getArtifactAbsolutePath,
  getArtifactVersionHistory,
  persistArtifact,
  reviseExistingArtifact,
} from './src/server/artifacts.ts';
import {
  companionCharacterMemories,
  companionFamilyProfiles,
  companionGallery,
  companionProfiles,
} from './src/db/schema.ts';
import {
  BLANK_COMPANION_SETTINGS,
  COMPANION_PERSONALITIES,
  COMPANION_PRESET_AVATARS,
  COMPANION_VOICES,
  activateCompanionProfile,
  buildVoiceStylePrompt,
  createCompanionProfile,
  deleteCompanionAvatar,
  deleteCompanionProfile,
  deleteFamilyMember,
  generateCompanionAvatar,
  getActiveCompanionProfile,
  getCompanionAvatarHistory,
  getCompanionCharacterMemories,
  getCompanionFamilyProfiles,
  getCompanionPreferences,
  getOrCreateCompanionProfile,
  listUserCompanions,
  parseDreamWorldState,
  parseVoiceSettings,
  readCompanionAvatarFile,
  saveCompanionAvatarBytes,
  saveDreamWorldState,
  updateCompanionLocation,
  updateCompanionProfile,
  upsertCompanionPreferences,
  upsertFamilyMember,
} from './src/server/companion.ts';
import {
  classifyContentRoute,
  parseAdultConversationSettings,
  resolveEffectiveMaturePolicy,
} from './src/server/mature-policy.ts';
import {
  DREAM_LIFE_PREF_KEY,
  DREAM_LIFE_UNDO_PREF_KEY,
  mergeDreamLifePatch,
  parseDreamLifeState,
  syncRelationshipStageWithLifeState,
} from './src/server/companion-life.ts';
import {
  finalizeChunkedZipUpload,
  getZipImportConfig,
  importCompanionMediaZip,
  initChunkedZipUpload,
  pickContextualLibraryMedia,
  writeZipUploadChunk,
} from './src/server/companion-zip.ts';
import {
  activateCompanionWorld,
  createCompanionWorld,
  deleteCompanionWorld,
  listCompanionWorlds,
  syncDreamLifePatchToActiveWorld,
  syncDreamWorldPatchToActiveWorld,
  syncRelationshipToActiveWorld,
  updateCompanionWorld,
  worldToDreamLifeState,
} from './src/server/companion-worlds.ts';
import {
  getWeatherForLocation,
  reverseGeocodeLocation,
  searchLocations,
} from './src/server/location-weather.ts';
import {
  attachVoiceLiveWebSocket,
  createVoiceSessionRecord,
  endVoiceSessionRecord,
  getVoiceProviderStatus,
} from './src/server/voice-live.ts';
import {
  COMPANION_GALLERY_CATEGORIES,
  type CompanionGalleryCategory,
  deleteAllGeneratedGalleryItems,
  deleteCompanionGalleryItem,
  generateAndSaveCompanionImage,
  generateAndSaveCompanionSong,
  generateAndSaveCompanionVoiceMessage,
  getCompanionGalleryStats,
  getGalleryStorageHealth,
  getMusicProviderStatus,
  listCompanionGallery,
  markGalleryItemPlayed,
  readCompanionGalleryFile,
  recoverCompanionGalleryStorage,
  resolveSafeGalleryPath,
  reuploadCompanionGalleryItem,
  saveCompanionGalleryBytes,
  saveSharedSongToGallery,
  searchAndSaveNaturePhotos,
  searchAuthorizedSongs,
  deleteRawCompanionBlob,
  detectMediaMimeFromBytes,
  readRawCompanionBlob,
  saveRawCompanionBlob,
  updateCompanionGalleryItem,
} from './src/server/companion-media.ts';
import { ALLOWED_EXTENSIONS, extractDocumentText, getExtension, splitIntoChunks } from './src/server/documents.ts';
import {
  USER_SAFE_IMAGE_UNAVAILABLE,
  editRasterImage,
  generateRasterImage,
  getProviderHealthSnapshot,
  getRecentImageAttempts,
  inspectImageBuffer,
  probeImageProviders,
} from './src/server/image-provider.ts';
import {
  getDiscoveredGeminiImageModels,
  getImageProviderCandidates,
  getImageProviderStatus,
  getMergedModelProfiles,
  getMissingImageConfiguration,
  getPublicModelProfiles,
  resolveProfile,
  testModelProfileConnection,
  updateModelOverride,
} from './src/server/model-registry.ts';
import { runOrchestrator } from './src/server/orchestrator.ts';
import { checkRateLimit, isSensitiveMemoryContent } from './src/server/security.ts';
import {
  getOrCreateAppSettings,
  getOrCreateUserPreferences,
  invalidateAppSettingsCache,
  logAuditEvent,
  logUsageEvent,
} from './src/server/settings.ts';
import { getTtsProviderStatus, synthesizeSpeech } from './src/server/tts-provider.ts';

const PORT = Number(process.env.PORT || 3000);
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Basic security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Strict allowlist CORS for Web + Capacitor Android WebView origins
const extraOrigins = (process.env.ANDROID_ALLOWED_ORIGINS || '')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const ALLOWED_CORS_ORIGINS = new Set<string>([
  'https://localhost',
  'capacitor://localhost',
  'http://localhost',
  'https://vektor-ai-workspa.ai.studio',
  'https://vektor-ai-workspa-1006009310920.asia-southeast1.run.app',
  ...(process.env.APP_URL ? [process.env.APP_URL.trim().replace(/\/+$/, '')] : []),
  ...extraOrigins,
]);

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && ALLOWED_CORS_ORIGINS.has(origin.replace(/\/+$/, ''))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type,Accept,X-Requested-With');
    res.setHeader('Access-Control-Max-Age', '86400');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

app.use(express.json({ limit: '15mb' }));

// File upload middleware (memory storage, 10 MB max)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

// Active streaming controllers keyed by user+conversation to prevent duplicate concurrent generations
const activeStreams = new Map<string, AbortController>();

// Public configuration endpoint (branding, theme, model registry — no secrets)
app.get('/api/config', async (_req: Request, res: Response) => {
  try {
    const [settings, models] = await Promise.all([
      getOrCreateAppSettings(),
      getPublicModelProfiles(),
    ]);
    const imgStatus = getImageProviderStatus();
    res.json({
      appName: settings.appName,
      logoText: settings.logoText,
      accentColor: settings.accentColor,
      defaultModel: 'vektor-auto',
      defaultTheme: settings.defaultTheme,
      memoryEnabled: settings.memoryEnabled,
      webSearchEnabled: settings.webSearchEnabled,
      voiceEnabled: settings.voiceEnabled,
      visionEnabled: settings.visionEnabled,
      models,
      imageGenerationAvailable: imgStatus.available,
    });
  } catch {
    res.status(500).json({ error: 'Failed to load workspace configuration.' });
  }
});

app.get('/api/models', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    const models = await getPublicModelProfiles();
    res.json({ models });
  } catch {
    res.status(500).json({ error: 'Failed to load model registry.' });
  }
});

app.get('/api/health', async (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  let dbStatus = 'unavailable';
  try {
    await db.execute(sql`SELECT 1`);
    dbStatus = 'connected';
  } catch {
    dbStatus = 'error';
  }
  res.json({
    status: dbStatus === 'connected' ? 'healthy' : 'degraded',
    database: dbStatus,
    aiConfigured: Boolean(process.env.GEMINI_API_KEY),
    firebaseProjectId: firebaseConfig.projectId,
    timestamp: new Date().toISOString(),
  });
});

// Public distribution metadata (never fabricates APK links; checks real file or env var)
const LOCAL_APK_PATHS = [
  path.resolve(process.cwd(), 'public/downloads/Vektor_AI.apk'),
  path.resolve(process.cwd(), 'dist/downloads/Vektor_AI.apk'),
];

async function findLocalApk(): Promise<{ filePath: string; sizeBytes: number } | null> {
  for (const filePath of LOCAL_APK_PATHS) {
    try {
      const stat = await fs.stat(filePath);
      if (stat.isFile() && stat.size > 0) {
        return { filePath, sizeBytes: stat.size };
      }
    } catch {
      // file does not exist
    }
  }
  return null;
}

const GITHUB_RELEASE_REPO = (process.env.GITHUB_RELEASE_REPO || 'Raguvaran007/ai').trim();
const GITHUB_RELEASE_CACHE_TTL_MS = 5 * 60_000;
let githubReleaseApkCache: {
  expiresAt: number;
  asset: { downloadUrl: string; sizeBytes: number; tagName: string } | null;
} = { expiresAt: 0, asset: null };

async function findPublishedGithubReleaseApk(): Promise<{
  downloadUrl: string;
  sizeBytes: number;
  tagName: string;
} | null> {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(GITHUB_RELEASE_REPO)) {
    return null;
  }
  const now = Date.now();
  if (now < githubReleaseApkCache.expiresAt) {
    return githubReleaseApkCache.asset;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
    const resp = await fetch(`https://api.github.com/repos/${GITHUB_RELEASE_REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Vektor-AI-Server' },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    if (!resp.ok) {
      githubReleaseApkCache = { expiresAt: now + 60_000, asset: null };
      return null;
    }
    const data = (await resp.json()) as {
      tag_name?: string;
      assets?: Array<{ name?: string; size?: number; browser_download_url?: string }>;
    };
    const apkAsset = (data.assets || []).find(
      (a) =>
        a.name &&
        /\.apk$/i.test(a.name) &&
        a.browser_download_url &&
        /^https:\/\/github\.com\/[^\s]+\.apk$/i.test(a.browser_download_url) &&
        typeof a.size === 'number' &&
        a.size > 0
    );
    const resolved = apkAsset
      ? {
          downloadUrl: apkAsset.browser_download_url!,
          sizeBytes: apkAsset.size!,
          tagName: data.tag_name || 'latest',
        }
      : null;
    githubReleaseApkCache = {
      expiresAt: now + (resolved ? GITHUB_RELEASE_CACHE_TTL_MS : 60_000),
      asset: resolved,
    };
    return resolved;
  } catch {
    githubReleaseApkCache = { expiresAt: now + 60_000, asset: null };
    return null;
  }
}

app.get('/api/distribution', async (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const localApk = await findLocalApk();
  const envApkUrl = (process.env.ANDROID_APK_DOWNLOAD_URL || '').trim();
  const validEnvUrl = /^https:\/\/[^\s]+$/i.test(envApkUrl) ? envApkUrl : null;
  const ghApk = !localApk && !validEnvUrl ? await findPublishedGithubReleaseApk() : null;
  const apkAvailable = Boolean(localApk || validEnvUrl || ghApk);

  res.json({
    webAppUrl: 'https://vektor-ai-workspa.ai.studio',
    appName: 'Vektor AI',
    packageId: 'com.vektor.ai',
    version: ghApk?.tagName && ghApk.tagName !== 'latest' ? ghApk.tagName.replace(/^v/i, '') : '1.0.0',
    firebaseProjectId: firebaseConfig.projectId,
    androidApk: {
      available: apkAvailable,
      downloadUrl: localApk || ghApk ? '/api/download/android' : validEnvUrl,
      source: localApk ? 'hosted-file' : validEnvUrl || ghApk ? 'external-release' : 'none',
      fileSizeBytes: localApk?.sizeBytes ?? ghApk?.sizeBytes ?? null,
      workflowName: 'Build Vektor AI Android APK',
      artifactName: 'Vektor_AI',
    },
  });
});

app.get('/api/download/android', async (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const localApk = await findLocalApk();
  if (!localApk) {
    const envApkUrl = (process.env.ANDROID_APK_DOWNLOAD_URL || '').trim();
    if (/^https:\/\/[^\s]+$/i.test(envApkUrl)) {
      res.redirect(302, envApkUrl);
      return;
    }
    const ghApk = await findPublishedGithubReleaseApk();
    if (ghApk) {
      res.redirect(302, ghApk.downloadUrl);
      return;
    }
    res.status(404).json({
      error: 'Vektor_AI.apk has not been built and uploaded yet. Run the GitHub Actions workflow "Build Vektor AI Android APK" to generate the real APK.',
      code: 'download/apk-not-available',
    });
    return;
  }
  res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  res.setHeader('Content-Disposition', 'attachment; filename="Vektor_AI.apk"');
  res.sendFile(localApk.filePath);
});

// Live Firebase Auth provider capability cache (safe public probes, zero secrets)
let authStatusCache: {
  expiresAt: number;
  data: {
    projectId: string;
    authDomain: string;
    providers: {
      google: boolean;
      phone: boolean;
      emailPassword: boolean;
    };
    authorizedDomains: string[];
    checkedAt: string;
  };
} | null = null;

async function probeFirebaseAuthProviders() {
  const now = Date.now();
  if (authStatusCache && authStatusCache.expiresAt > now) {
    return authStatusCache.data;
  }

  let phoneEnabled = false;
  let emailPasswordEnabled = false;
  let authorizedDomains: string[] = [];

  try {
    const apiKey = firebaseConfig.apiKey;
    const [projRes, phoneRes, emailRes] = await Promise.all([
      fetch(`https://identitytoolkit.googleapis.com/v1/projects?key=${encodeURIComponent(apiKey)}`, {
        signal: AbortSignal.timeout(5000),
      }).catch(() => null),
      fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:sendVerificationCode?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phoneNumber: '+919999999999', recaptchaToken: 'status-probe' }),
          signal: AbortSignal.timeout(5000),
        }
      ).catch(() => null),
      fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: 'provider-status-probe@invalid.example',
            password: 'probe',
            returnSecureToken: true,
          }),
          signal: AbortSignal.timeout(5000),
        }
      ).catch(() => null),
    ]);

    if (projRes && projRes.ok) {
      const projJson = (await projRes.json()) as { authorizedDomains?: string[] };
      if (Array.isArray(projJson.authorizedDomains)) {
        authorizedDomains = projJson.authorizedDomains;
      }
    }

    if (phoneRes) {
      const phoneJson = (await phoneRes.json().catch(() => ({}))) as { error?: { message?: string } };
      const msg = phoneJson.error?.message || '';
      // OPERATION_NOT_ALLOWED explicitly means Phone Auth is disabled in Console.
      // Any captcha/credential/quota error means the provider IS enabled.
      phoneEnabled = msg !== '' && !msg.includes('OPERATION_NOT_ALLOWED');
    }

    if (emailRes) {
      const emailJson = (await emailRes.json().catch(() => ({}))) as { error?: { message?: string } };
      const msg = emailJson.error?.message || '';
      emailPasswordEnabled =
        msg !== '' && !msg.includes('PASSWORD_LOGIN_DISABLED') && !msg.includes('OPERATION_NOT_ALLOWED');
    }
  } catch {
    // keep safe defaults (Google enabled)
  }

  const data = {
    projectId: firebaseConfig.projectId,
    authDomain: firebaseConfig.authDomain,
    providers: {
      google: true,
      phone: phoneEnabled,
      emailPassword: emailPasswordEnabled,
    },
    authorizedDomains,
    checkedAt: new Date().toISOString(),
  };

  authStatusCache = {
    data,
    expiresAt: now + 60_000,
  };
  return data;
}

app.get('/api/auth/status', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.query.refresh === '1') {
    authStatusCache = null;
  }
  const status = await probeFirebaseAuthProviders();
  res.json(status);
});

// Rate-limit & validate SMS OTP requests before the client invokes Firebase reCAPTCHA/SMS
app.post('/api/auth/phone-otp/check', (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const parsed = z
    .object({
      phoneNumber: z.string().regex(/^\+[1-9]\d{6,14}$/, 'Enter a valid international phone number.'),
    })
    .safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Invalid phone number.',
      code: 'auth/invalid-phone-number',
    });
    return;
  }

  const clientIp = req.ip || 'unknown';
  const phoneHash = crypto.createHash('sha256').update(parsed.data.phoneNumber).digest('hex').slice(0, 16);

  const ipLimit = checkRateLimit(`otp-ip:${clientIp}`, 8);
  if (!ipLimit.allowed) {
    res.status(429).json({
      error: `Too many OTP requests from this network. Please wait ${ipLimit.retryAfterSec}s before trying again.`,
      code: 'auth/too-many-requests',
      retryAfterSec: ipLimit.retryAfterSec,
    });
    return;
  }

  const phoneLimit = checkRateLimit(`otp-phone:${phoneHash}`, 3);
  if (!phoneLimit.allowed) {
    res.status(429).json({
      error: `Too many OTP requests for this number. Please wait ${phoneLimit.retryAfterSec}s before requesting a new code.`,
      code: 'auth/too-many-requests',
      retryAfterSec: phoneLimit.retryAfterSec,
    });
    return;
  }

  res.json({ ok: true });
});

// Current authenticated user & preferences
app.get('/api/me', requireAuth, async (req: AuthRequest, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const [prefs, settings, models] = await Promise.all([
      getOrCreateUserPreferences(req.dbUser!.id),
      getOrCreateAppSettings(),
      getMergedModelProfiles(),
    ]);
    res.json({
      user: req.dbUser,
      preferences: prefs,
      firebaseProjectId: firebaseConfig.projectId,
      settings: {
        appName: settings.appName,
        logoText: settings.logoText,
        accentColor: settings.accentColor,
        defaultModel: 'vektor-auto',
        defaultTheme: settings.defaultTheme,
        memoryEnabled: settings.memoryEnabled,
        webSearchEnabled: settings.webSearchEnabled,
        voiceEnabled: settings.voiceEnabled,
        visionEnabled: settings.visionEnabled,
      },
      models,
    });
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to load profile.',
      code: 'api/me-failed',
    });
  }
});

// Create or update the authenticated user's profile after Firebase identity verification
app.post('/api/auth/profile', requireAuth, async (req: AuthRequest, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const schema = z.object({
      displayName: z.string().trim().min(1).max(80).optional(),
    });
    const body = schema.parse(req.body ?? {});

    let currentUser = req.dbUser!;
    if (body.displayName) {
      const [updated] = await db
        .update(users)
        .set({
          displayName: body.displayName,
          updatedAt: new Date(),
        })
        .where(eq(users.id, currentUser.id))
        .returning({
          id: users.id,
          uid: users.uid,
          email: users.email,
          displayName: users.displayName,
          photoUrl: users.photoUrl,
          role: users.role,
          isActive: users.isActive,
        });
      if (updated) {
        currentUser = {
          ...updated,
          phoneNumber: req.dbUser!.phoneNumber ?? null,
          emailVerified: req.dbUser!.emailVerified ?? false,
          signInProvider: req.dbUser!.signInProvider ?? null,
        };
      }
    }

    const prefs = await getOrCreateUserPreferences(currentUser.id);
    res.json({
      user: currentUser,
      preferences: prefs,
      firebaseProjectId: firebaseConfig.projectId,
    });
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Invalid profile payload.',
      code: 'api/profile-invalid',
    });
  }
});

const prefsSchema = z.object({
  theme: z.enum(['dark', 'light']).optional(),
  preferredLanguage: z.enum(['auto', 'en', 'ta']).optional(),
  defaultModel: z.string().max(80).optional(),
  defaultMode: z.enum(['instant', 'standard', 'deep_research']).optional(),
  memoryEnabled: z.boolean().optional(),
  voiceName: z.enum(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']).optional(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
  matureModeEnabled: z.boolean().optional(),
  matureStylePref: z.enum(['off', 'romantic_tasteful', 'glamour_fashion', 'adult_education']).optional(),
});

app.put('/api/preferences', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = prefsSchema.parse(req.body);
    const existing = await getOrCreateUserPreferences(req.dbUser!.id);
    if (parsed.matureModeEnabled === true && (!existing.ageVerified || !existing.matureConsentAccepted)) {
      res.status(403).json({
        error: 'Adult age verification and consent are required before enabling Mature Mode (18+).',
      });
      return;
    }
    const [updated] = await db
      .update(userPreferences)
      .set({
        ...(parsed.theme ? { theme: parsed.theme } : {}),
        ...(parsed.preferredLanguage ? { preferredLanguage: parsed.preferredLanguage } : {}),
        ...(parsed.defaultModel ? { defaultModel: (await resolveProfile(parsed.defaultModel)).id } : {}),
        ...(parsed.defaultMode ? { defaultMode: parsed.defaultMode } : {}),
        ...(typeof parsed.memoryEnabled === 'boolean' ? { memoryEnabled: parsed.memoryEnabled } : {}),
        ...(parsed.voiceName ? { voiceName: parsed.voiceName } : {}),
        ...(parsed.accentColor !== undefined ? { accentColor: parsed.accentColor } : {}),
        ...(typeof parsed.matureModeEnabled === 'boolean' ? { matureModeEnabled: parsed.matureModeEnabled } : {}),
        ...(parsed.matureStylePref ? { matureStylePref: parsed.matureStylePref } : {}),
        updatedAt: new Date(),
      })
      .where(eq(userPreferences.userId, req.dbUser!.id))
      .returning();
    res.json({ preferences: updated });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid preferences payload.' });
  }
});

app.post('/api/preferences/verify-age', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const body = z
      .object({
        confirmedAdult: z.literal(true),
        consentAccepted: z.literal(true),
        enableMatureMode: z.boolean().optional(),
        matureStylePref: z.enum(['off', 'romantic_tasteful', 'glamour_fashion', 'adult_education']).optional(),
      })
      .parse(req.body ?? {});
    await getOrCreateUserPreferences(req.dbUser!.id);
    const [updated] = await db
      .update(userPreferences)
      .set({
        ageVerified: true,
        ageVerifiedAt: new Date(),
        matureConsentAccepted: true,
        matureModeEnabled: body.enableMatureMode ?? true,
        matureStylePref: body.matureStylePref ?? 'romantic_tasteful',
        updatedAt: new Date(),
      })
      .where(eq(userPreferences.userId, req.dbUser!.id))
      .returning();
    await logAuditEvent({
      userId: req.dbUser!.id,
      userEmail: req.dbUser!.email,
      action: 'MATURE_MODE_CONSENT',
      resource: 'user_preferences',
      details: `Adult verification and consent recorded (style: ${updated.matureStylePref}).`,
    });
    res.json({ ok: true, preferences: updated });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Age verification confirmation required.' });
  }
});

// Private 18+ Adult Conversation Mode settings for AI Companion (owner-scoped, age-confirmed, zero schema migration)
app.get('/api/companion/adult-settings', requireAuth, async (req: AuthRequest, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const userId = req.dbUser!.id;
    const [profile, uPrefs] = await Promise.all([
      getActiveCompanionProfile(userId),
      getOrCreateUserPreferences(userId),
    ]);
    const prefRows = profile ? await getCompanionPreferences(profile.id, userId) : [];
    const prefsMap: Record<string, string> = {};
    for (const r of prefRows) prefsMap[r.preferenceKey] = r.preferenceValue;
    const settings = parseAdultConversationSettings({
      companionPrefsMap: prefsMap,
      userPrefs: uPrefs,
      companionProfile: profile || undefined,
    });
    res.json({ ok: true, settings });
  } catch (err) {
    console.error('Adult settings GET error:', err);
    res.status(500).json({ error: 'Failed to load adult conversation settings.' });
  }
});

const adultSettingsPutSchema = z.object({
  ageVerified: z.boolean().optional(),
  consentAccepted: z.boolean().optional(),
  enabled: z.boolean().optional(),
  conversationStyle: z.enum(['balanced', 'romantic_intimate', 'education_health', 'off']).optional(),
  directVocabulary: z.boolean().optional(),
  fadeToBlackStorytelling: z.boolean().optional(),
  respectfulBoundaries: z.boolean().optional(),
});

app.put('/api/companion/adult-settings', requireAuth, async (req: AuthRequest, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const userId = req.dbUser!.id;
    const parsed = adultSettingsPutSchema.parse(req.body ?? {});
    const [profile, uPrefs] = await Promise.all([
      getOrCreateCompanionProfile(userId),
      getOrCreateUserPreferences(userId),
    ]);
    const prefRows = await getCompanionPreferences(profile.id, userId);
    const prefsMap: Record<string, string> = {};
    for (const r of prefRows) prefsMap[r.preferenceKey] = r.preferenceValue;
    const current = parseAdultConversationSettings({
      companionPrefsMap: prefsMap,
      userPrefs: uPrefs,
      companionProfile: profile,
    });

    const nextAgeVerified =
      typeof parsed.ageVerified === 'boolean' ? parsed.ageVerified : current.ageVerified;
    const nextConsent =
      typeof parsed.consentAccepted === 'boolean'
        ? parsed.consentAccepted
        : current.consentAccepted || nextAgeVerified;
    const wantsEnable =
      typeof parsed.enabled === 'boolean' ? parsed.enabled : current.enabled;

    if (wantsEnable && (!nextAgeVerified || !nextConsent)) {
      res.status(403).json({
        error: '18+ age confirmation and consent are required before enabling Adult Conversation Mode.',
      });
      return;
    }

    const nextStyle =
      parsed.conversationStyle ??
      (wantsEnable
        ? current.conversationStyle === 'off'
          ? 'balanced'
          : current.conversationStyle
        : 'off');
    const nextEnabled = wantsEnable && nextAgeVerified && nextConsent && nextStyle !== 'off';
    const nextDirectVocab =
      typeof parsed.directVocabulary === 'boolean' ? parsed.directVocabulary : current.directVocabulary;
    const nextFadeToBlack =
      typeof parsed.fadeToBlackStorytelling === 'boolean'
        ? parsed.fadeToBlackStorytelling
        : current.fadeToBlackStorytelling;
    const nextRespectful =
      typeof parsed.respectfulBoundaries === 'boolean'
        ? parsed.respectfulBoundaries
        : current.respectfulBoundaries;

    await upsertCompanionPreferences(profile.id, userId, {
      adultConversationStyle: nextStyle,
      adultDirectVocabulary: String(nextDirectVocab),
      adultFadeToBlack: String(nextFadeToBlack),
      adultRespectfulBoundaries: String(nextRespectful),
      adultConsentConfirmed: String(nextConsent),
    });

    const syncedMatureStylePref = !nextEnabled
      ? 'off'
      : nextStyle === 'education_health'
        ? 'adult_education'
        : 'romantic_tasteful';

    await Promise.all([
      updateCompanionProfile(userId, {
        ageVerified: nextAgeVerified,
        matureModeEnabled: nextEnabled,
      }),
      db
        .update(userPreferences)
        .set({
          ageVerified: nextAgeVerified,
          ...(nextAgeVerified && !uPrefs.ageVerifiedAt ? { ageVerifiedAt: new Date() } : {}),
          matureConsentAccepted: nextConsent,
          matureModeEnabled: nextEnabled,
          matureStylePref: syncedMatureStylePref,
          updatedAt: new Date(),
        })
        .where(eq(userPreferences.userId, userId)),
    ]);

    if (nextAgeVerified && !current.ageVerified) {
      await logAuditEvent({
        userId,
        userEmail: req.dbUser!.email,
        action: 'MATURE_MODE_CONSENT',
        resource: 'companion_adult_settings',
        details: `Companion 18+ Adult Conversation Mode verified (style: ${nextStyle}).`,
      });
    }

    res.json({
      ok: true,
      settings: {
        enabled: nextEnabled,
        ageVerified: nextAgeVerified,
        consentAccepted: nextConsent,
        conversationStyle: nextStyle,
        directVocabulary: nextDirectVocab,
        fadeToBlackStorytelling: nextFadeToBlack,
        respectfulBoundaries: nextRespectful,
      },
    });
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Invalid adult conversation settings.',
    });
  }
});

// Download authenticated user's own data export as JSON (strictly scoped to req.dbUser!.id, no secrets/raw binaries)
app.get('/api/me/export', requireAuth, async (req: AuthRequest, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const userId = req.dbUser!.id;
    const [
      prefs,
      userProjects,
      userConvs,
      userMessages,
      memories,
      tasks,
      companions,
      charMemories,
      familyProfiles,
      galleryMeta,
    ] = await Promise.all([
      getOrCreateUserPreferences(userId),
      db.select().from(projects).where(eq(projects.userId, userId)).orderBy(desc(projects.updatedAt)),
      db.select().from(conversations).where(eq(conversations.userId, userId)).orderBy(desc(conversations.updatedAt)),
      db
        .select({
          id: messages.id,
          conversationId: messages.conversationId,
          role: messages.role,
          content: messages.content,
          model: messages.model,
          feedback: messages.feedback,
          createdAt: messages.createdAt,
        })
        .from(messages)
        .innerJoin(conversations, eq(messages.conversationId, conversations.id))
        .where(eq(conversations.userId, userId))
        .orderBy(desc(messages.createdAt))
        .limit(2000),
      db.select().from(userMemories).where(eq(userMemories.userId, userId)).orderBy(desc(userMemories.updatedAt)),
      db.select().from(userTasks).where(eq(userTasks.userId, userId)).orderBy(desc(userTasks.updatedAt)),
      db.select().from(companionProfiles).where(eq(companionProfiles.userId, userId)).orderBy(desc(companionProfiles.updatedAt)),
      db
        .select()
        .from(companionCharacterMemories)
        .where(eq(companionCharacterMemories.userId, userId))
        .orderBy(desc(companionCharacterMemories.createdAt)),
      db
        .select()
        .from(companionFamilyProfiles)
        .where(eq(companionFamilyProfiles.userId, userId)),
      db
        .select({
          id: companionGallery.id,
          companionId: companionGallery.companionId,
          category: companionGallery.category,
          mediaType: companionGallery.mediaType,
          title: companionGallery.title,
          caption: companionGallery.caption,
          source: companionGallery.source,
          mimeType: companionGallery.mimeType,
          fileSize: companionGallery.fileSize,
          isFavorite: companionGallery.isFavorite,
          createdAt: companionGallery.createdAt,
        })
        .from(companionGallery)
        .where(eq(companionGallery.userId, userId))
        .orderBy(desc(companionGallery.createdAt))
        .limit(500),
    ]);

    const payload = {
      exportedAt: new Date().toISOString(),
      app: 'Vektor AI',
      account: {
        id: req.dbUser!.id,
        email: req.dbUser!.email,
        displayName: req.dbUser!.displayName,
        role: req.dbUser!.role,
      },
      preferences: prefs,
      projects: userProjects,
      conversations: userConvs,
      messages: userMessages,
      memories,
      tasks,
      companions,
      companionMemories: charMemories,
      companionFamily: familyProfiles,
      companionGalleryMetadata: galleryMeta,
    };

    const dateStamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="vektor-ai-export-${dateStamp}.json"`);
    res.send(JSON.stringify(payload, null, 2));
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to export account data.',
    });
  }
});

// Delete current user account & cascading records
app.delete('/api/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.dbUser!.id;
    await logAuditEvent({
      userId,
      userEmail: req.dbUser!.email,
      action: 'DELETE_ACCOUNT',
      resource: 'users',
      details: `User deleted their own account.`,
    });
    await db.delete(users).where(eq(users.id, userId));
    res.json({ deleted: true });
  } catch {
    res.status(500).json({ error: 'Failed to delete account.' });
  }
});

// ---------------- PROJECTS ----------------
app.get('/api/projects', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select()
      .from(projects)
      .where(eq(projects.userId, req.dbUser!.id))
      .orderBy(desc(projects.updatedAt));
    res.json({ projects: rows });
  } catch {
    res.status(500).json({ error: 'Failed to load projects.' });
  }
});

const projectSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(600).optional(),
  instructions: z.string().max(3000).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});

app.post('/api/projects', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const data = projectSchema.parse(req.body);
    const [created] = await db
      .insert(projects)
      .values({
        userId: req.dbUser!.id,
        name: data.name,
        description: data.description ?? '',
        instructions: data.instructions ?? '',
        color: data.color ?? '#8B5CF6',
      })
      .returning();
    res.status(201).json({ project: created });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid project data.' });
  }
});

app.put('/api/projects/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid project ID.' });
      return;
    }
    const data = projectSchema.partial().parse(req.body);
    const [updated] = await db
      .update(projects)
      .set({ ...data, updatedAt: new Date() })
      .where(and(eq(projects.id, id), eq(projects.userId, req.dbUser!.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    res.json({ project: updated });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid project update.' });
  }
});

app.delete('/api/projects/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid project ID.' });
      return;
    }
    const [deleted] = await db
      .delete(projects)
      .where(and(eq(projects.id, id), eq(projects.userId, req.dbUser!.id)))
      .returning({ id: projects.id });
    if (!deleted) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    res.json({ deleted: true });
  } catch {
    res.status(500).json({ error: 'Failed to delete project.' });
  }
});

// ---------------- CONVERSATIONS & MESSAGES ----------------
app.get('/api/conversations', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const projectId = typeof req.query.projectId === 'string' ? Number(req.query.projectId) : null;
    const archivedFilter = typeof req.query.archived === 'string' ? req.query.archived : 'false';
    const typeFilter = typeof req.query.assistantType === 'string' ? req.query.assistantType : 'all';
    const olderRaw = typeof req.query.olderThanDays === 'string' ? Number(req.query.olderThanDays) : 0;

    const conditions = [eq(conversations.userId, req.dbUser!.id)];
    if (archivedFilter === 'true') {
      conditions.push(eq(conversations.isArchived, true));
    } else if (archivedFilter !== 'all') {
      conditions.push(eq(conversations.isArchived, false));
    }
    if (typeFilter === 'companion') {
      conditions.push(eq(conversations.assistantType, 'companion'));
    } else if (typeFilter === 'ai') {
      conditions.push(ne(conversations.assistantType, 'companion'));
    }
    if (Number.isInteger(olderRaw) && olderRaw > 0 && olderRaw <= 3650) {
      const cutoff = new Date(Date.now() - olderRaw * 24 * 60 * 60 * 1000);
      conditions.push(lt(conversations.updatedAt, cutoff));
    }
    if (search) {
      const pattern = `%${search}%`;
      conditions.push(
        or(
          ilike(conversations.title, pattern),
          sql`EXISTS (
            SELECT 1 FROM ${messages} m
            WHERE m.conversation_id = ${conversations.id}
              AND m.user_id = ${req.dbUser!.id}
              AND m.content ILIKE ${pattern}
          )`
        )!
      );
    }
    if (projectId && Number.isInteger(projectId)) {
      conditions.push(eq(conversations.projectId, projectId));
    }

    const rows = await db
      .select()
      .from(conversations)
      .where(and(...conditions))
      .orderBy(desc(conversations.isPinned), desc(conversations.updatedAt))
      .limit(200);
    res.json({ conversations: rows });
  } catch {
    res.status(500).json({ error: 'Failed to load conversations.' });
  }
});

const createConvSchema = z.object({
  title: z.string().min(1).max(160).optional(),
  projectId: z.number().int().nullable().optional(),
  mode: z.enum(['instant', 'standard', 'deep_research']).optional(),
  model: z.string().max(80).optional(),
  assistantType: z.enum(['assistant', 'developer', 'research', 'companion']).optional(),
  webSearchDefault: z.boolean().optional(),
  isPinned: z.boolean().optional(),
  isArchived: z.boolean().optional(),
});

app.post('/api/conversations', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const data = createConvSchema.parse(req.body ?? {});
    if (data.projectId) {
      const [proj] = await db
        .select({ id: projects.id })
        .from(projects)
        .where(and(eq(projects.id, data.projectId), eq(projects.userId, req.dbUser!.id)))
        .limit(1);
      if (!proj) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
    }
    const [created] = await db
      .insert(conversations)
      .values({
        userId: req.dbUser!.id,
        projectId: data.projectId ?? null,
        title: data.title ?? 'New conversation',
        mode: data.mode ?? 'instant',
        model: (await resolveProfile(data.model)).id,
        assistantType: data.assistantType ?? 'assistant',
        webSearchDefault: data.webSearchDefault ?? false,
      })
      .returning();
    res.status(201).json({ conversation: created });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to create conversation.' });
  }
});

app.get('/api/conversations/:id/messages', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const convId = Number(req.params.id);
    if (!Number.isInteger(convId)) {
      res.status(400).json({ error: 'Invalid conversation ID.' });
      return;
    }
    const [conv] = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, convId), eq(conversations.userId, req.dbUser!.id)))
      .limit(1);
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    const rows = await db
      .select()
      .from(messages)
      .where(and(eq(messages.conversationId, convId), eq(messages.userId, req.dbUser!.id)))
      .orderBy(messages.createdAt);
    res.json({ conversation: conv, messages: rows });
  } catch {
    res.status(500).json({ error: 'Failed to load messages.' });
  }
});

app.patch('/api/conversations/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const convId = Number(req.params.id);
    if (!Number.isInteger(convId)) {
      res.status(400).json({ error: 'Invalid conversation ID.' });
      return;
    }
    const data = createConvSchema.partial().parse(req.body ?? {});
    const [updated] = await db
      .update(conversations)
      .set({
        ...(data.title ? { title: data.title } : {}),
        ...(data.projectId !== undefined ? { projectId: data.projectId } : {}),
        ...(data.mode ? { mode: data.mode } : {}),
        ...(data.model ? { model: (await resolveProfile(data.model)).id } : {}),
        ...(data.assistantType ? { assistantType: data.assistantType } : {}),
        ...(data.webSearchDefault !== undefined ? { webSearchDefault: data.webSearchDefault } : {}),
        ...(data.isPinned !== undefined ? { isPinned: data.isPinned } : {}),
        ...(data.isArchived !== undefined ? { isArchived: data.isArchived } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(conversations.id, convId), eq(conversations.userId, req.dbUser!.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json({ conversation: updated });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid update.' });
  }
});

app.post('/api/conversations/:id/branch', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const convId = Number(req.params.id);
    if (!Number.isInteger(convId) || convId <= 0) {
      res.status(400).json({ error: 'Invalid conversation ID.' });
      return;
    }
    const { messageId } = z.object({ messageId: z.number().int().positive().optional() }).parse(req.body ?? {});
    const [source] = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, convId), eq(conversations.userId, req.dbUser!.id)))
      .limit(1);
    if (!source) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    const sourceMsgs = await db
      .select()
      .from(messages)
      .where(and(eq(messages.conversationId, convId), eq(messages.userId, req.dbUser!.id)))
      .orderBy(messages.createdAt);

    let slice = sourceMsgs;
    if (messageId) {
      const idx = sourceMsgs.findIndex((m) => m.id === messageId);
      if (idx >= 0) slice = sourceMsgs.slice(0, idx + 1);
    }

    const [branched] = await db
      .insert(conversations)
      .values({
        userId: req.dbUser!.id,
        projectId: source.projectId,
        title: `${source.title.slice(0, 130)} (Branch)`,
        mode: source.mode,
        model: source.model,
        assistantType: source.assistantType,
        webSearchDefault: source.webSearchDefault,
      })
      .returning();

    if (slice.length > 0) {
      await db.insert(messages).values(
        slice.map((m) => ({
          conversationId: branched.id,
          userId: req.dbUser!.id,
          role: m.role,
          content: m.content,
          status: m.status,
          model: m.model,
          mode: m.mode,
          language: m.language,
          intent: m.intent,
          sourcesJson: m.sourcesJson,
          chartDataJson: m.chartDataJson,
          toolCallsJson: m.toolCallsJson,
          verificationJson: m.verificationJson,
        }))
      );
    }

    res.status(201).json({ conversation: branched, copiedMessages: slice.length });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to branch conversation.' });
  }
});

app.get('/api/conversations/:id/export', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const convId = Number(req.params.id);
    if (!Number.isInteger(convId) || convId <= 0) {
      res.status(400).json({ error: 'Invalid conversation ID.' });
      return;
    }
    const format = req.query.format === 'json' ? 'json' : 'md';
    const [conv] = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, convId), eq(conversations.userId, req.dbUser!.id)))
      .limit(1);
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    const rows = await db
      .select()
      .from(messages)
      .where(and(eq(messages.conversationId, convId), eq(messages.userId, req.dbUser!.id)))
      .orderBy(messages.createdAt);

    const safeTitle = conv.title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 60) || 'conversation';
    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeTitle}.json"`);
      res.send(JSON.stringify({ conversation: conv, messages: rows }, null, 2));
      return;
    }
    const md = [
      `# ${conv.title}`,
      '',
      ...rows.map((m) => `### ${m.role === 'user' ? 'User' : 'Vektor'}\n\n${m.content}\n`),
    ].join('\n');
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeTitle}.md"`);
    res.send(md);
  } catch {
    res.status(500).json({ error: 'Failed to export conversation.' });
  }
});

app.post('/api/artifacts/zip', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      archiveName: z.string().min(1).max(80).optional(),
      files: z
        .array(
          z.object({
            filename: z.string().min(1).max(120),
            content: z.string().max(500_000),
          })
        )
        .min(1)
        .max(40),
    });
    const { archiveName = 'vektor-canvas', files } = schema.parse(req.body ?? {});
    const safeArchive = archiveName.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 60) || 'vektor-canvas';
    const seen = new Set<string>();
    const zipEntries: Array<{ name: string; content: string }> = [];
    for (const file of files) {
      const base = path.basename(file.filename).replace(/[^a-zA-Z0-9._-]/g, '_') || 'file.txt';
      const safeName = seen.has(base) ? `${seen.size}_${base}` : base;
      seen.add(safeName);
      zipEntries.push({ name: safeName, content: file.content });
    }
    const zipBuffer = await generateZipBuffer(zipEntries);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${safeArchive}.zip"`);
    res.setHeader('Content-Length', String(zipBuffer.length));
    res.send(zipBuffer);
  } catch (err) {
    if (!res.headersSent) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid ZIP request.' });
    }
  }
});

app.post('/api/artifacts/export-zip', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      archiveName: z.string().min(1).max(80).optional(),
      artifactIds: z.array(z.number().int().positive()).min(1).max(20),
    });
    const { archiveName = 'vektor-studio-images', artifactIds } = schema.parse(req.body ?? {});
    const safeArchive = archiveName.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 60) || 'vektor-studio-images';
    const rows = await db
      .select()
      .from(generatedArtifacts)
      .where(and(eq(generatedArtifacts.userId, req.dbUser!.id), inArray(generatedArtifacts.id, artifactIds)));
    if (rows.length === 0) {
      res.status(404).json({ error: 'No matching artifacts found.' });
      return;
    }
    const seen = new Set<string>();
    const zipEntries: Array<{ name: string; content: Buffer }> = [];
    for (const row of rows) {
      const absPath = getArtifactAbsolutePath(row.storageKey);
      const bytes = await fs.readFile(absPath);
      const base = path.basename(row.filename).replace(/[^a-zA-Z0-9._-]/g, '_') || `artifact_${row.id}`;
      const safeName = seen.has(base) ? `${row.id}_${base}` : base;
      seen.add(safeName);
      zipEntries.push({ name: safeName, content: bytes });
    }
    const zipBuffer = await generateZipBuffer(zipEntries);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${safeArchive}.zip"`);
    res.setHeader('Content-Length', String(zipBuffer.length));
    res.send(zipBuffer);
  } catch (err) {
    if (!res.headersSent) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'ZIP export failed.' });
    }
  }
});

// ---------------- TASKS, REMINDERS & AUTOMATIONS ----------------
const taskCreateSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().max(1000).optional(),
  category: z.enum(['reminder', 'task', 'report', 'automation']).optional(),
  schedule: z.enum(['once', 'daily', 'weekly', 'monthly']).optional(),
  dueAt: z.string().datetime().nullable().optional(),
});

const taskPatchSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  description: z.string().max(1000).optional(),
  category: z.enum(['reminder', 'task', 'report', 'automation']).optional(),
  schedule: z.enum(['once', 'daily', 'weekly', 'monthly']).optional(),
  dueAt: z.string().datetime().nullable().optional(),
  status: z.enum(['active', 'paused', 'completed']).optional(),
});

app.get('/api/tasks', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select()
      .from(userTasks)
      .where(eq(userTasks.userId, req.dbUser!.id))
      .orderBy(desc(userTasks.updatedAt))
      .limit(100);
    res.json({ tasks: rows });
  } catch {
    res.status(500).json({ error: 'Failed to load tasks.' });
  }
});

app.post('/api/tasks', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const body = taskCreateSchema.parse(req.body ?? {});
    const [task] = await db
      .insert(userTasks)
      .values({
        userId: req.dbUser!.id,
        title: body.title,
        description: body.description ?? '',
        category: body.category ?? 'reminder',
        schedule: body.schedule ?? 'once',
        dueAt: body.dueAt ? new Date(body.dueAt) : null,
        status: 'active',
      })
      .returning();
    res.status(201).json({ task });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid task payload.' });
  }
});

app.patch('/api/tasks/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid task ID.' });
      return;
    }
    const body = taskPatchSchema.parse(req.body ?? {});
    const [updated] = await db
      .update(userTasks)
      .set({
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.category !== undefined ? { category: body.category } : {}),
        ...(body.schedule !== undefined ? { schedule: body.schedule } : {}),
        ...(body.dueAt !== undefined ? { dueAt: body.dueAt ? new Date(body.dueAt) : null } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(userTasks.id, id), eq(userTasks.userId, req.dbUser!.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    res.json({ task: updated });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid task update.' });
  }
});

app.delete('/api/tasks/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid task ID.' });
      return;
    }
    const [deleted] = await db
      .delete(userTasks)
      .where(and(eq(userTasks.id, id), eq(userTasks.userId, req.dbUser!.id)))
      .returning({ id: userTasks.id });
    if (!deleted) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }
    res.json({ deleted: true });
  } catch {
    res.status(500).json({ error: 'Failed to delete task.' });
  }
});

app.post('/api/conversations/bulk-delete', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const body = z
      .object({
        ids: z.array(z.number().int().positive()).max(500).optional(),
        deleteAll: z.boolean().optional(),
        archived: z.enum(['true', 'false', 'all']).optional(),
        assistantType: z.enum(['all', 'ai', 'companion']).optional(),
        olderThanDays: z.number().int().min(1).max(3650).nullable().optional(),
      })
      .parse(req.body ?? {});

    const conditions = [eq(conversations.userId, req.dbUser!.id)];

    if (body.deleteAll) {
      if (body.archived === 'true') {
        conditions.push(eq(conversations.isArchived, true));
      } else if (body.archived === 'false') {
        conditions.push(eq(conversations.isArchived, false));
      }
      if (body.assistantType === 'companion') {
        conditions.push(eq(conversations.assistantType, 'companion'));
      } else if (body.assistantType === 'ai') {
        conditions.push(ne(conversations.assistantType, 'companion'));
      }
      if (body.olderThanDays && body.olderThanDays > 0) {
        const cutoff = new Date(Date.now() - body.olderThanDays * 24 * 60 * 60 * 1000);
        conditions.push(lt(conversations.updatedAt, cutoff));
      }
    } else if (body.ids && body.ids.length > 0) {
      conditions.push(inArray(conversations.id, body.ids));
    } else {
      res.status(400).json({ error: 'Provide conversation IDs or enable deleteAll.' });
      return;
    }

    const deletedRows = await db
      .delete(conversations)
      .where(and(...conditions))
      .returning({ id: conversations.id });

    // Messages cascade-delete automatically via FK; Gallery, Worlds, Our Life, and independent memories are preserved.
    res.json({
      deletedCount: deletedRows.length,
      deletedIds: deletedRows.map((r) => r.id),
    });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Bulk delete failed.' });
  }
});

app.delete('/api/conversations/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const convId = Number(req.params.id);
    if (!Number.isInteger(convId)) {
      res.status(400).json({ error: 'Invalid conversation ID.' });
      return;
    }
    const [deleted] = await db
      .delete(conversations)
      .where(and(eq(conversations.id, convId), eq(conversations.userId, req.dbUser!.id)))
      .returning({ id: conversations.id });
    if (!deleted) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    res.json({ deleted: true, id: deleted.id });
  } catch {
    res.status(500).json({ error: 'Failed to delete conversation.' });
  }
});

// Message actions: feedback / edit / delete
app.patch('/api/messages/:id/feedback', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const msgId = Number(req.params.id);
    const { feedback } = z.object({ feedback: z.enum(['up', 'down']).nullable() }).parse(req.body);
    const [updated] = await db
      .update(messages)
      .set({ feedback })
      .where(and(eq(messages.id, msgId), eq(messages.userId, req.dbUser!.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    if ((feedback === 'up' || feedback === 'down') && updated.model) {
      recordUserFeedbackScore(updated.model, feedback);
    }
    res.json({ message: updated });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid feedback.' });
  }
});

app.delete('/api/messages/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const msgId = Number(req.params.id);
    const [deleted] = await db
      .delete(messages)
      .where(and(eq(messages.id, msgId), eq(messages.userId, req.dbUser!.id)))
      .returning({ id: messages.id });
    if (!deleted) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    res.json({ deleted: true });
  } catch {
    res.status(500).json({ error: 'Failed to delete message.' });
  }
});

app.post('/api/messages/bulk-delete', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { ids } = z
      .object({ ids: z.array(z.number().int().positive()).min(1).max(200) })
      .parse(req.body ?? {});
    const deleted = await db
      .delete(messages)
      .where(and(eq(messages.userId, req.dbUser!.id), inArray(messages.id, ids)))
      .returning({ id: messages.id });
    res.json({ deletedCount: deleted.length, deletedIds: deleted.map((d) => d.id) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete messages.' });
  }
});

app.patch('/api/messages/:id/reaction', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const msgId = Number(req.params.id);
    if (!Number.isInteger(msgId) || msgId <= 0) {
      res.status(400).json({ error: 'Invalid message ID.' });
      return;
    }
    const { reaction } = z
      .object({ reaction: z.string().max(16).nullable() })
      .parse(req.body ?? {});
    const [existing] = await db
      .select()
      .from(messages)
      .where(and(eq(messages.id, msgId), eq(messages.userId, req.dbUser!.id)))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    const currentMeta =
      existing.attachmentMetaJson && typeof existing.attachmentMetaJson === 'object'
        ? (existing.attachmentMetaJson as Record<string, unknown>)
        : {};
    const nextMeta = { ...currentMeta, reaction: reaction || null };
    const [updated] = await db
      .update(messages)
      .set({ attachmentMetaJson: nextMeta })
      .where(and(eq(messages.id, msgId), eq(messages.userId, req.dbUser!.id)))
      .returning();
    res.json({ message: updated });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save reaction.' });
  }
});

// Real-time SSE AI Chat Streaming Endpoint
const chatStreamSchema = z.object({
  conversationId: z.number().int().optional(),
  prompt: z.string().min(1).max(20000),
  mode: z.enum(['instant', 'standard', 'deep_research']).optional(),
  assistantType: z.enum(['assistant', 'developer', 'research', 'companion']).optional(),
  model: z.string().max(80).optional(),
  companionPersonality: z.string().max(40).optional(),
  companionLanguage: z.enum(['auto', 'en', 'ta', 'tanglish']).optional(),
  webSearch: z.boolean().optional(),
  projectId: z.number().int().nullable().optional(),
  documentIds: z.array(z.number().int()).max(10).optional(),
  regenerateFromMessageId: z.number().int().optional(),
  imageAttachment: z
    .object({
      mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/gif']),
      data: z.string().max(10_000_000),
      name: z.string().max(200),
    })
    .nullable()
    .optional(),
});

app.post('/api/chat/stream', requireAuth, async (req: AuthRequest, res: Response) => {
  const reqStartedAt = Date.now();
  const user = req.dbUser!;

  let body: z.infer<typeof chatStreamSchema>;
  try {
    body = chatStreamSchema.parse(req.body);
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid chat request.' });
    return;
  }

  // Parallel DB lookups for settings (cached), user preferences, and optional existing conversation
  const [settings, prefs, existingRows] = await Promise.all([
    getOrCreateAppSettings(),
    getOrCreateUserPreferences(user.id),
    body.conversationId
      ? db
          .select()
          .from(conversations)
          .where(and(eq(conversations.id, body.conversationId), eq(conversations.userId, user.id)))
          .limit(1)
      : Promise.resolve([]),
  ]);

  // Rate limiting
  const limit = checkRateLimit(`chat:${user.id}`, settings.maxRequestsPerMinute || 30);
  if (!limit.allowed) {
    res.status(429).json({
      error: `Rate limit reached. Please retry in ${limit.retryAfterSec}s.`,
      code: 'rate_limit',
    });
    return;
  }

  const mode =
    body.mode ??
    (body.assistantType === 'research'
      ? 'deep_research'
      : 'instant');
  const requestedProfile = await resolveProfile(body.model ?? prefs.defaultModel ?? 'vektor-auto');
  const model = requestedProfile.id;
  const existingConv = body.conversationId ? existingRows[0] : undefined;
  const existingType = existingConv?.assistantType;
  const assistantType: 'assistant' | 'developer' | 'research' | 'companion' =
    existingType === 'companion'
      ? 'companion'
      : body.assistantType ??
        (existingType === 'developer' || existingType === 'research' || existingType === 'assistant'
          ? existingType
          : 'assistant');

  // Find or create conversation
  let convId = body.conversationId;
  let projectInstructions: string | null = null;
  if (convId) {
    const existing = existingRows[0];
    if (!existing) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    if (existing.projectId) {
      const [proj] = await db
        .select({ instructions: projects.instructions })
        .from(projects)
        .where(and(eq(projects.id, existing.projectId), eq(projects.userId, user.id)))
        .limit(1);
      projectInstructions = proj?.instructions ?? null;
    }
  } else {
    const title = body.prompt.trim().replace(/\s+/g, ' ').slice(0, 68) || 'New conversation';
    const [created] = await db
      .insert(conversations)
      .values({
        userId: user.id,
        projectId: body.projectId ?? null,
        title,
        mode,
        model,
        assistantType,
        webSearchDefault: Boolean(body.webSearch),
      })
      .returning();
    convId = created.id;
    if (created.projectId) {
      const [proj] = await db
        .select({ instructions: projects.instructions })
        .from(projects)
        .where(and(eq(projects.id, created.projectId), eq(projects.userId, user.id)))
        .limit(1);
      projectInstructions = proj?.instructions ?? null;
    }
  }

  // Cancel any stale stream for same user/conversation to prevent duplicate requests
  const streamKey = `${user.id}:${convId}`;
  activeStreams.get(streamKey)?.abort();
  const controller = new AbortController();
  activeStreams.set(streamKey, controller);

  // Per-request timeout protection (30s instant, 60s standard, 90s deep research)
  const timeoutMs = mode === 'instant' ? 30_000 : mode === 'deep_research' ? 90_000 : 60_000;
  let timedOut = false;
  const timeoutTimer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  // CRITICAL: listen on `res` close (client disconnect), NOT `req` close (which fires as soon as POST body is read!)
  res.on('close', () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  });

  // Save user message (unless regenerating an assistant reply)
  let userMsgId: number | null = null;
  if (!body.regenerateFromMessageId) {
    const [savedUserMsg] = await db
      .insert(messages)
      .values({
        conversationId: convId,
        userId: user.id,
        role: 'user',
        content: body.prompt,
        status: 'completed',
        model,
        mode,
        attachmentMetaJson: body.imageAttachment
          ? { type: 'image', name: body.imageAttachment.name, mimeType: body.imageAttachment.mimeType }
          : body.documentIds && body.documentIds.length > 0
            ? { type: 'documents', documentIds: body.documentIds }
            : null,
      })
      .returning();
    userMsgId = savedUserMsg.id;
  }

  // Configure SSE headers to prevent buffering
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const emit = (event: string, data: unknown) => {
    if (!res.writableEnded) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    }
  };

  emit('init', { conversationId: convId, userMessageId: userMsgId, model, mode });
  if (assistantType !== 'companion') {
    emit('status', { label: 'Connecting to AI', steps: ['Connecting to AI'], streamingStarted: false });
  }

  try {
    const result = await runOrchestrator({
      userId: user.id,
      conversationId: convId,
      userPrompt: body.prompt,
      mode,
      assistantType,
      model,
      webSearchEnabled: Boolean(body.webSearch),
      globalWebSearchAllowed: settings.webSearchEnabled,
      memoryEnabled: settings.memoryEnabled && prefs.memoryEnabled,
      preferredLanguage: prefs.preferredLanguage,
      companionPersonality: body.companionPersonality ?? null,
      companionLanguage: body.companionLanguage ?? null,
      appName: settings.appName,
      globalSystemInstructions: settings.systemInstructions,
      projectInstructions,
      maxContextMessages: settings.maxContextMessages || 24,
      imageAttachment: settings.visionEnabled ? body.imageAttachment ?? null : null,
      documentIds: body.documentIds,
      signal: controller.signal,
      emit,
    });

    if (timedOut && result.status === 'interrupted') {
      const timeoutErr = classifyAiError(new Error(`Request timed out after ${timeoutMs}ms`), result.model);
      result.status = 'error';
      result.failureCode = timeoutErr.code;
      result.errorMessage = timeoutErr.message;
      result.suggestModelSwitch = timeoutErr.suggestModelSwitch;
      if (!result.content || result.content === '*(Generation stopped)*') {
        result.content = `Error: ${timeoutErr.message}`;
      }
      emit('error', {
        message: timeoutErr.message,
        code: timeoutErr.code,
        retryable: true,
        suggestModelSwitch: timeoutErr.suggestModelSwitch,
      });
    }

    const contentToSave =
      result.content ||
      (result.status === 'error' && result.errorMessage ? `Error: ${result.errorMessage}` : '');

    let savedAssistantMsg: typeof messages.$inferSelect | undefined;
    if (body.regenerateFromMessageId) {
      const [existingAssistant] = await db
        .select({ id: messages.id, parentMessageId: messages.parentMessageId })
        .from(messages)
        .where(
          and(
            eq(messages.id, body.regenerateFromMessageId),
            eq(messages.conversationId, convId),
            eq(messages.userId, user.id),
            eq(messages.role, 'assistant')
          )
        )
        .limit(1);

      if (existingAssistant) {
        const [updatedAssistant] = await db
          .update(messages)
          .set({
            content: contentToSave,
            status: result.status,
            model: result.model,
            mode,
            language: result.language,
            intent: result.intent,
            durationMs: result.durationMs,
            verificationJson: result.verification,
            progressStepsJson: result.progressSteps,
            sourcesJson: result.sources,
            chartDataJson: result.charts.length > 0 ? result.charts : null,
            toolCallsJson: result.toolCalls.length > 0 ? result.toolCalls : null,
            artifactsJson: result.artifacts.length > 0 ? result.artifacts : null,
            attachmentMetaJson: result.attachmentMeta ?? null,
            parentMessageId: existingAssistant.parentMessageId ?? userMsgId,
          })
          .where(and(eq(messages.id, existingAssistant.id), eq(messages.userId, user.id)))
          .returning();
        savedAssistantMsg = updatedAssistant;
      }
    }

    if (!savedAssistantMsg) {
      const [insertedAssistant] = await db
        .insert(messages)
        .values({
          conversationId: convId,
          userId: user.id,
          role: 'assistant',
          content: contentToSave,
          status: result.status,
          model: result.model,
          mode,
          language: result.language,
          intent: result.intent,
          durationMs: result.durationMs,
          verificationJson: result.verification,
          progressStepsJson: result.progressSteps,
          sourcesJson: result.sources,
          chartDataJson: result.charts.length > 0 ? result.charts : null,
          toolCallsJson: result.toolCalls.length > 0 ? result.toolCalls : null,
          artifactsJson: result.artifacts.length > 0 ? result.artifacts : null,
          attachmentMetaJson: result.attachmentMeta ?? null,
          parentMessageId: body.regenerateFromMessageId ?? userMsgId,
        })
        .returning();
      savedAssistantMsg = insertedAssistant;
    }

    await Promise.all([
      db
        .update(conversations)
        .set({ updatedAt: new Date(), model: requestedProfile.id, mode })
        .where(and(eq(conversations.id, convId), eq(conversations.userId, user.id))),
      logUsageEvent({
        userId: user.id,
        endpoint: '/api/chat/stream',
        model: result.model,
        mode,
        status: result.status,
        durationMs: result.durationMs,
        toolCount: result.toolCalls.length,
        webSearchUsed: result.sources.length > 0,
        errorMessage: result.errorMessage,
      }),
    ]);

    if (result.status === 'error') {
      console.warn(
        JSON.stringify({
          event: 'chat_stream_failure',
          mode,
          profile: requestedProfile.id,
          effectiveModel: result.model,
          failureCode: result.failureCode ?? 'unknown',
          totalDurationMs: Date.now() - reqStartedAt,
        })
      );
    }

    emit('done', {
      message: {
        ...savedAssistantMsg,
        errorCode: result.failureCode ?? null,
        suggestModelSwitch: result.suggestModelSwitch ?? false,
        routingProfile: result.routingProfile,
        metrics: result.metrics,
      },
      conversationId: convId,
      effectiveModel: result.model,
      routingProfile: result.routingProfile,
      metrics: result.metrics,
    });
  } catch (error) {
    const classified = classifyAiError(error, model);
    await logUsageEvent({
      userId: user.id,
      endpoint: '/api/chat/stream',
      model,
      mode,
      status: 'error',
      durationMs: Date.now() - reqStartedAt,
      errorMessage: classified.message,
    });
    emit('error', {
      message: classified.message,
      code: classified.code,
      retryable: classified.retryable,
      suggestModelSwitch: classified.suggestModelSwitch,
    });
  } finally {
    clearTimeout(timeoutTimer);
    if (activeStreams.get(streamKey) === controller) {
      activeStreams.delete(streamKey);
    }
    if (!res.writableEnded) {
      res.end();
    }
  }
});

// ---------------- MEMORIES ----------------
app.get('/api/memories', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select({
        id: userMemories.id,
        category: userMemories.category,
        content: userMemories.content,
        source: userMemories.source,
        isActive: userMemories.isActive,
        createdAt: userMemories.createdAt,
        updatedAt: userMemories.updatedAt,
      })
      .from(userMemories)
      .where(eq(userMemories.userId, req.dbUser!.id))
      .orderBy(desc(userMemories.updatedAt));
    res.json({ memories: rows });
  } catch {
    res.status(500).json({ error: 'Failed to load memories.' });
  }
});

const memorySchema = z.object({
  category: z
    .enum(['preference', 'language', 'project', 'decision', 'fact', 'nickname', 'hobby', 'song', 'poetry', 'date', 'personal'])
    .optional(),
  content: z.string().min(2).max(1000),
  isActive: z.boolean().optional(),
});

app.post('/api/memories', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const data = memorySchema.parse(req.body);
    if (isSensitiveMemoryContent(data.content)) {
      res.status(400).json({
        error: 'For your safety, passwords, API keys, tokens, and sensitive personal IDs cannot be saved in AI memory.',
      });
      return;
    }
    const [vec] = await embedTexts([data.content]);
    const [created] = await db
      .insert(userMemories)
      .values({
        userId: req.dbUser!.id,
        category: data.category ?? 'preference',
        content: data.content.trim(),
        source: 'manual',
        embedding: vec,
        isActive: data.isActive ?? true,
      })
      .returning({
        id: userMemories.id,
        category: userMemories.category,
        content: userMemories.content,
        source: userMemories.source,
        isActive: userMemories.isActive,
        createdAt: userMemories.createdAt,
        updatedAt: userMemories.updatedAt,
      });
    res.status(201).json({ memory: created });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid memory data.' });
  }
});

app.put('/api/memories/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid memory ID.' });
      return;
    }
    const data = memorySchema.partial().parse(req.body);
    if (data.content && isSensitiveMemoryContent(data.content)) {
      res.status(400).json({ error: 'Sensitive credentials cannot be stored in AI memory.' });
      return;
    }
    let embeddingUpdate: number[] | null | undefined;
    if (data.content) {
      const [vec] = await embedTexts([data.content]);
      embeddingUpdate = vec;
    }
    const [updated] = await db
      .update(userMemories)
      .set({
        ...(data.category ? { category: data.category } : {}),
        ...(data.content ? { content: data.content.trim() } : {}),
        ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
        ...(embeddingUpdate !== undefined ? { embedding: embeddingUpdate } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(userMemories.id, id), eq(userMemories.userId, req.dbUser!.id)))
      .returning({
        id: userMemories.id,
        category: userMemories.category,
        content: userMemories.content,
        source: userMemories.source,
        isActive: userMemories.isActive,
        createdAt: userMemories.createdAt,
        updatedAt: userMemories.updatedAt,
      });
    if (!updated) {
      res.status(404).json({ error: 'Memory not found.' });
      return;
    }
    res.json({ memory: updated });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid memory update.' });
  }
});

app.delete('/api/memories/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const [deleted] = await db
      .delete(userMemories)
      .where(and(eq(userMemories.id, id), eq(userMemories.userId, req.dbUser!.id)))
      .returning({ id: userMemories.id });
    if (!deleted) {
      res.status(404).json({ error: 'Memory not found.' });
      return;
    }
    res.json({ deleted: true });
  } catch {
    res.status(500).json({ error: 'Failed to delete memory.' });
  }
});

app.delete('/api/memories', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await db.delete(userMemories).where(eq(userMemories.userId, req.dbUser!.id));
    res.json({ cleared: true });
  } catch {
    res.status(500).json({ error: 'Failed to clear memories.' });
  }
});

// ---------------- DOCUMENTS & KNOWLEDGE BASE (RAG) ----------------
app.get('/api/documents', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select()
      .from(documents)
      .where(eq(documents.userId, req.dbUser!.id))
      .orderBy(desc(documents.createdAt));
    res.json({ documents: rows });
  } catch {
    res.status(500).json({ error: 'Failed to load documents.' });
  }
});

app.post('/api/documents/upload', requireAuth, upload.single('file'), async (req: AuthRequest, res: Response) => {
  try {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'No file uploaded.' });
      return;
    }
    const ext = getExtension(file.originalname);
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      res.status(400).json({
        error: `Unsupported file type (${ext || 'unknown'}). Allowed types include PDF, DOCX, TXT, MD, CSV, JSON, XML, HTML, and source code files.`,
      });
      return;
    }

    const extracted = await extractDocumentText(file.buffer, file.originalname, file.mimetype);
    if (!extracted) {
      res.status(400).json({ error: 'Could not extract readable text from this file.' });
      return;
    }

    const chunks = splitIntoChunks(extracted);
    const embeddings = await embedTexts(chunks.map((c) => c.content));

    // Optional short summary
    let summary = extracted.slice(0, 220).replace(/\s+/g, ' ').trim();
    try {
      const sumRes = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: `Summarize the following document excerpt in 2 concise sentences:\n\n${extracted.slice(0, 4500)}`,
        store: false,
      });
      if (sumRes.output_text) summary = sumRes.output_text.trim().slice(0, 400);
    } catch {
      // keep fallback snippet
    }

    const rawProjectId = typeof req.body?.projectId === 'string' || typeof req.body?.projectId === 'number'
      ? Number(req.body.projectId)
      : null;
    let validProjectId: number | null = null;
    if (rawProjectId && Number.isInteger(rawProjectId)) {
      const [proj] = await db
        .select({ id: projects.id })
        .from(projects)
        .where(and(eq(projects.id, rawProjectId), eq(projects.userId, req.dbUser!.id)))
        .limit(1);
      if (proj) validProjectId = proj.id;
    }

    const [docRow] = await db
      .insert(documents)
      .values({
        userId: req.dbUser!.id,
        projectId: validProjectId,
        filename: file.originalname.slice(0, 200),
        mimeType: file.mimetype || 'text/plain',
        fileSize: file.size,
        charCount: extracted.length,
        chunkCount: chunks.length,
        status: 'ready',
        summary,
      })
      .returning();

    if (chunks.length > 0) {
      await db.insert(documentChunks).values(
        chunks.map((c, idx) => ({
          documentId: docRow.id,
          userId: req.dbUser!.id,
          chunkIndex: c.chunkIndex,
          content: c.content,
          tokenEstimate: c.tokenEstimate,
          embedding: embeddings[idx] ?? null,
          pageRef: c.pageRef,
        }))
      );
    }

    await logAuditEvent({
      userId: req.dbUser!.id,
      userEmail: req.dbUser!.email,
      action: 'UPLOAD_DOCUMENT',
      resource: 'documents',
      details: `${file.originalname} (${chunks.length} chunks)`,
    });

    res.status(201).json({ document: docRow });
  } catch (error) {
    console.error('Document upload error:', error);
    res.status(500).json({ error: error instanceof Error ? error.message : 'Document processing failed.' });
  }
});

app.get('/api/documents/:id/chunks', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid document ID.' });
      return;
    }
    const [doc] = await db
      .select({ id: documents.id, filename: documents.filename })
      .from(documents)
      .where(and(eq(documents.id, id), eq(documents.userId, req.dbUser!.id)))
      .limit(1);
    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    const chunks = await db
      .select({
        id: documentChunks.id,
        chunkIndex: documentChunks.chunkIndex,
        pageRef: documentChunks.pageRef,
        tokenEstimate: documentChunks.tokenEstimate,
        content: documentChunks.content,
      })
      .from(documentChunks)
      .where(and(eq(documentChunks.documentId, id), eq(documentChunks.userId, req.dbUser!.id)))
      .orderBy(documentChunks.chunkIndex)
      .limit(60);
    res.json({ document: doc, chunks });
  } catch {
    res.status(500).json({ error: 'Failed to load document chunks.' });
  }
});

app.patch('/api/documents/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid document ID.' });
      return;
    }
    const { projectId } = z.object({ projectId: z.number().int().nullable() }).parse(req.body);
    if (projectId !== null) {
      const [proj] = await db
        .select({ id: projects.id })
        .from(projects)
        .where(and(eq(projects.id, projectId), eq(projects.userId, req.dbUser!.id)))
        .limit(1);
      if (!proj) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
    }
    const [updated] = await db
      .update(documents)
      .set({ projectId })
      .where(and(eq(documents.id, id), eq(documents.userId, req.dbUser!.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    res.json({ document: updated });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid document update.' });
  }
});

app.delete('/api/documents/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const [deleted] = await db
      .delete(documents)
      .where(and(eq(documents.id, id), eq(documents.userId, req.dbUser!.id)))
      .returning({ id: documents.id });
    if (!deleted) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    res.json({ deleted: true });
  } catch {
    res.status(500).json({ error: 'Failed to delete document.' });
  }
});

// ---------------- WEB SEARCH HISTORY ----------------
app.get('/api/search-history', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select()
      .from(webSearchHistory)
      .where(eq(webSearchHistory.userId, req.dbUser!.id))
      .orderBy(desc(webSearchHistory.createdAt))
      .limit(50);
    res.json({ history: rows });
  } catch {
    res.status(500).json({ error: 'Failed to load search history.' });
  }
});

app.delete('/api/search-history/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid search history ID.' });
      return;
    }
    const [deleted] = await db
      .delete(webSearchHistory)
      .where(and(eq(webSearchHistory.id, id), eq(webSearchHistory.userId, req.dbUser!.id)))
      .returning({ id: webSearchHistory.id });
    if (!deleted) {
      res.status(404).json({ error: 'Search history item not found.' });
      return;
    }
    res.json({ deleted: true });
  } catch {
    res.status(500).json({ error: 'Failed to delete search history item.' });
  }
});

// ---------------- VOICE (STT & TTS) ----------------
app.get('/api/voice/history', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select()
      .from(voiceHistory)
      .where(eq(voiceHistory.userId, req.dbUser!.id))
      .orderBy(desc(voiceHistory.createdAt))
      .limit(40);
    res.json({ history: rows });
  } catch {
    res.status(500).json({ error: 'Failed to load voice history.' });
  }
});

app.delete('/api/voice/history/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid voice history ID.' });
      return;
    }
    const [deleted] = await db
      .delete(voiceHistory)
      .where(and(eq(voiceHistory.id, id), eq(voiceHistory.userId, req.dbUser!.id)))
      .returning({ id: voiceHistory.id });
    if (!deleted) {
      res.status(404).json({ error: 'Voice history entry not found.' });
      return;
    }
    res.json({ deleted: true, id: deleted.id });
  } catch {
    res.status(500).json({ error: 'Failed to delete voice history entry.' });
  }
});

async function transcribeAudioBuffer(params: {
  audioBase64: string;
  mimeType: string;
  language?: string;
  userId: number;
}): Promise<{ transcript: string; durationMs: number }> {
  const start = Date.now();
  const normalizedMime = params.mimeType.split(';')[0].trim() || 'audio/webm';
  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.5-transcribe',
    input: [
      { type: 'audio', data: params.audioBase64, mime_type: normalizedMime as 'audio/webm' },
      {
        type: 'text',
        text:
          params.language === 'ta-IN'
            ? 'Transcribe this speech accurately in Tamil or mixed Tamil-English.'
            : 'Transcribe this speech accurately in its spoken language (English, Tamil, or mixed Tanglish).',
      },
    ],
    store: false,
  });

  const transcript = (interaction.output_text ?? '').trim();
  const durationMs = Date.now() - start;

  await db.insert(voiceHistory).values({
    userId: params.userId,
    direction: 'stt',
    language: params.language ?? 'auto',
    transcript: transcript || '(No speech detected)',
    durationMs,
  });

  return { transcript, durationMs };
}

app.post('/api/voice/transcribe', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      audioBase64: z.string().min(10).max(12_000_000),
      mimeType: z.string().max(80).default('audio/webm'),
      language: z.string().max(20).optional(),
    });
    const { audioBase64, mimeType, language } = schema.parse(req.body);
    const result = await transcribeAudioBuffer({
      audioBase64,
      mimeType,
      language,
      userId: req.dbUser!.id,
    });
    res.json({ ok: true, ...result });
  } catch (error) {
    console.error('Transcription error:', error);
    res.status(500).json({ error: error instanceof Error ? error.message : 'Speech recognition failed.' });
  }
});

app.post('/api/companion/transcribe', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      audioBase64: z.string().min(10).max(12_000_000),
      mimeType: z.string().max(80).default('audio/webm'),
      language: z.string().max(20).optional(),
    });
    const { audioBase64, mimeType, language } = schema.parse(req.body);
    const result = await transcribeAudioBuffer({
      audioBase64,
      mimeType,
      language,
      userId: req.dbUser!.id,
    });
    res.json({ ok: true, ...result });
  } catch (error) {
    console.error('Companion transcription error:', error);
    res.status(500).json({ ok: false, error: error instanceof Error ? error.message : 'Speech recognition failed.' });
  }
});

app.get('/api/providers/status', requireAuth, async (_req: AuthRequest, res: Response) => {
  const voiceStatus = getVoiceProviderStatus();
  res.json({
    ok: true,
    tts: { available: getTtsProviderStatus().available },
    music: { available: getMusicProviderStatus().available },
    voice: { available: voiceStatus.liveAvailable || voiceStatus.fallbackAvailable },
    image: { available: getImageProviderStatus().available },
  });
});

app.post('/api/voice/speak', requireAuth, async (req: AuthRequest, res: Response) => {
  const start = Date.now();
  try {
    const schema = z.object({
      text: z.string().min(1).max(2500),
      voice: z.enum(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']).optional(),
      language: z.string().max(20).optional(),
      style: z.string().max(240).optional(),
      tone: z.enum(['cute_sweet', 'warm_romantic', 'playful_smiling', 'soft_gentle']).optional(),
      speed: z.number().min(0.75).max(1.5).optional(),
      pitch: z.number().min(0.85).max(1.25).optional(),
      expressiveness: z.number().min(0).max(100).optional(),
    });
    const { text, voice = 'Kore', language = 'en-US', style, tone, speed, pitch, expressiveness } = schema.parse(req.body);
    const computedStyle =
      style?.trim() ||
      (tone || speed || pitch || expressiveness !== undefined
        ? buildVoiceStylePrompt({
            tone: tone || 'cute_sweet',
            speed,
            pitch,
            expressiveness,
            gender: voice === 'Kore' || voice === 'Zephyr' ? 'Female' : 'Male',
          })
        : 'Clear, natural, calm assistant');

    const synth = await synthesizeSpeech({
      text,
      voice,
      language,
      style: computedStyle,
      speed,
      pitch,
      maxChars: 2200,
    });

    if (!synth.ok || !synth.audioBase64) {
      res.status(502).json({ error: synth.error || 'No audio was returned by the speech synthesizer.' });
      return;
    }

    await db.insert(voiceHistory).values({
      userId: req.dbUser!.id,
      direction: 'tts',
      language,
      transcript: text.slice(0, 500),
      voiceName: voice,
      durationMs: Date.now() - start,
    });

    res.json({
      audioBase64: synth.audioBase64,
      mimeType: synth.mimeType ?? 'audio/wav',
      provider: synth.provider,
    });
  } catch (error) {
    console.error('TTS error:', error);
    res.status(500).json({ error: error instanceof Error ? error.message : 'Text-to-speech failed.' });
  }
});

// Alias route for real-time voice clients
app.post('/api/voice/synthesize', requireAuth, async (req: AuthRequest, res: Response) => {
  const start = Date.now();
  try {
    const schema = z.object({
      text: z.string().min(1).max(2500),
      voice: z.enum(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']).optional(),
      language: z.string().max(20).optional(),
      style: z.string().max(240).optional(),
      tone: z.enum(['cute_sweet', 'warm_romantic', 'playful_smiling', 'soft_gentle']).optional(),
      speed: z.number().min(0.75).max(1.5).optional(),
      pitch: z.number().min(0.85).max(1.25).optional(),
    });
    const { text, voice = 'Kore', language = 'en-US', style, tone, speed, pitch } = schema.parse(req.body);
    const computedStyle =
      style?.trim() ||
      (tone || speed || pitch
        ? buildVoiceStylePrompt({
            tone: tone || 'cute_sweet',
            speed,
            pitch,
            gender: voice === 'Kore' || voice === 'Zephyr' ? 'Female' : 'Male',
          })
        : 'Clear, natural, calm assistant');
    const synth = await synthesizeSpeech({
      text,
      voice,
      language,
      style: computedStyle,
      speed,
      pitch,
      maxChars: 2200,
    });
    if (!synth.ok || !synth.audioBase64) {
      res.status(502).json({ error: synth.error || 'No audio returned by speech provider.' });
      return;
    }
    await db.insert(voiceHistory).values({
      userId: req.dbUser!.id,
      direction: 'tts',
      language,
      transcript: text.slice(0, 500),
      voiceName: voice,
      durationMs: Date.now() - start,
    });
    res.json({
      audioBase64: synth.audioBase64,
      mimeType: synth.mimeType ?? 'audio/wav',
      provider: synth.provider,
    });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Speech synthesis failed.' });
  }
});

app.get('/api/voice/status', requireAuth, async (_req: AuthRequest, res: Response) => {
  res.json(getVoiceProviderStatus());
});

app.get('/api/voice/providers', requireAuth, async (_req: AuthRequest, res: Response) => {
  res.json({
    ...getVoiceProviderStatus(),
    voices: COMPANION_VOICES,
    languages: [
      { id: 'auto', label: 'Auto-detect (Tamil / Tanglish / English)' },
      { id: 'ta-IN', label: 'Tamil (தமிழ்)' },
      { id: 'tanglish', label: 'Tanglish' },
      { id: 'en-US', label: 'English' },
    ],
    personalities: [
      { id: 'natural', label: 'Natural' },
      { id: 'sweet', label: 'Sweet' },
      { id: 'romantic', label: 'Romantic' },
      { id: 'caring', label: 'Caring' },
      { id: 'playful', label: 'Playful' },
      { id: 'calm', label: 'Calm' },
      { id: 'professional', label: 'Professional' },
      { id: 'friendly', label: 'Friendly' },
    ],
  });
});

app.post('/api/voice/session', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      mode: z.enum(['assistant', 'companion']).default('assistant'),
      conversationId: z.number().int().positive().nullable().optional(),
    });
    const { mode, conversationId = null } = schema.parse(req.body ?? {});
    const created = createVoiceSessionRecord({
      userId: req.dbUser!.id,
      mode,
      conversationId,
    });
    if (!created.ok) {
      res.status(429).json({ error: created.error });
      return;
    }
    const status = getVoiceProviderStatus();
    let activeCharacter: { name: string; voiceId: string; location: string } | null = null;
    if (mode === 'companion') {
      const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
      activeCharacter = {
        name: profile.companionName,
        voiceId: profile.voiceId,
        location: profile.locationCity || profile.currentLocation || profile.hometown,
      };
    }
    res.json({
      sessionId: created.session.id,
      wsPath: '/api/voice/live',
      ...status,
      activeCharacter,
    });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Could not start voice session.' });
  }
});

app.post('/api/voice/end', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : undefined;
    endVoiceSessionRecord(req.dbUser!.id, sessionId);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Failed to end voice session.' });
  }
});

// ---------------- LOCATION & REAL-TIME WEATHER ----------------
app.get('/api/location/search', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const q = String(req.query.q ?? '').trim();
    if (q.length < 2) {
      res.json({ results: [] });
      return;
    }
    const results = await searchLocations(q);
    res.json({ results });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Location search failed.' });
  }
});

app.post('/api/location/reverse', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
    });
    const { latitude, longitude } = schema.parse(req.body ?? {});
    const location = await reverseGeocodeLocation(latitude, longitude);
    res.json({ location });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Reverse geocoding failed.' });
  }
});

// ---------------- AI COMPANION ----------------
const companionProfilePatchSchema = z.object({
  companionName: z.string().min(1).max(60).optional(),
  characterAge: z.number().int().min(18).max(80).optional(),
  gender: z.string().min(1).max(30).optional(),
  birthday: z.string().min(1).max(60).optional(),
  hometown: z.string().min(1).max(80).optional(),
  currentLocation: z.string().min(1).max(120).optional(),
  locationCity: z.string().min(1).max(80).optional(),
  locationState: z.string().max(80).optional(),
  locationCountry: z.string().min(1).max(80).optional(),
  locationLat: z.number().min(-90).max(90).nullable().optional(),
  locationLon: z.number().min(-180).max(180).nullable().optional(),
  locationTimezone: z.string().min(1).max(64).optional(),
  familyBackground: z.string().max(1200).optional(),
  fictionalBiography: z.string().max(1200).optional(),
  hobbies: z.string().max(400).optional(),
  favoriteThings: z.string().max(600).optional(),
  nicknamePreference: z.string().max(120).optional(),
  appearanceDescription: z.string().max(1000).optional(),
  characterStyle: z.enum(['realistic', 'anime', 'cinematic', 'traditional', '3d', 'fantasy']).optional(),
  bodyType: z.string().max(60).optional(),
  skinTone: z.string().max(60).optional(),
  eyeColor: z.string().max(60).optional(),
  hairstyle: z.string().max(100).optional(),
  defaultOutfit: z.string().max(120).optional(),
  relationshipStage: z
    .enum([
      'new_match',
      'friend',
      'close_friend',
      'dating',
      'engaged',
      'married',
      'romantic_partner',
      'devoted_partner',
    ])
    .optional(),
  personalityType: z
    .enum(['girlfriend', 'boyfriend', 'best_friend', 'friendly', 'emotional_support', 'romantic_poet', 'custom'])
    .optional(),
  avatarUrl: z.string().max(200).optional(),
  preferredLanguage: z.enum(['auto', 'en', 'ta', 'tanglish']).optional(),
  voiceId: z.enum(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']).optional(),
  conversationStyle: z.enum(['gentle', 'warm', 'playful', 'poetic']).optional(),
  romanticStyle: z.enum(['sweet_caring', 'playful_flirty', 'poetic_soulful', 'mature_romantic']).optional(),
  playfulnessLevel: z.enum(['low', 'medium', 'high']).optional(),
  humorLevel: z.enum(['low', 'medium', 'high']).optional(),
  emojiLevel: z.enum(['none', 'low', 'medium', 'high']).optional(),
  responseLength: z.enum(['short', 'balanced', 'expressive']).optional(),
  customInstructions: z.string().max(2000).optional(),
  memoryEnabled: z.boolean().optional(),
  autoPlayVoice: z.boolean().optional(),
  matureModeEnabled: z.boolean().optional(),
  ageVerified: z.boolean().optional(),
  galleryPrivate: z.boolean().optional(),
  linkHometownLocation: z.boolean().optional(),
});

const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 3 * 1024 * 1024 },
});

const galleryUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

const VALID_GALLERY_CATEGORIES = new Set<string>(COMPANION_GALLERY_CATEGORIES.map((c) => c.id));

app.get('/api/companion/profile', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.dbUser!.id;
    const [profile, companions] = await Promise.all([
      getActiveCompanionProfile(userId),
      listUserCompanions(userId),
    ]);

    if (!profile) {
      res.json({
        profile: null,
        hasCompanion: false,
        companions: [],
        preferences: {},
        avatarHistory: [],
        familyMembers: [],
        characterMemories: [],
        worlds: [],
        activeWorldId: null,
        activeWorld: null,
        stateVersion: 1,
        personalities: COMPANION_PERSONALITIES,
        voices: COMPANION_VOICES,
        presetAvatars: COMPANION_PRESET_AVATARS,
        galleryCategories: COMPANION_GALLERY_CATEGORIES,
        imageProvider: { available: getImageProviderStatus().available, provider: '', note: '' },
        musicProvider: { available: getMusicProviderStatus().available, provider: '', model: '', note: '' },
        ttsProvider: { available: getTtsProviderStatus().available },
      });
      return;
    }

    const [prefRows, avatarHistory, familyMembers, characterMemories, worldState] = await Promise.all([
      getCompanionPreferences(profile.id, userId),
      getCompanionAvatarHistory(profile.id, userId),
      getCompanionFamilyProfiles(profile.id, userId),
      getCompanionCharacterMemories(profile.id, userId),
      listCompanionWorlds(userId, profile.id),
    ]);
    const preferences: Record<string, string> = {};
    for (const r of prefRows) preferences[r.preferenceKey] = r.preferenceValue;
    res.json({
      profile,
      hasCompanion: true,
      companions,
      preferences,
      avatarHistory,
      familyMembers,
      characterMemories,
      worlds: worldState?.worlds || [],
      activeWorldId: worldState?.activeWorldId || null,
      activeWorld: worldState?.activeWorld || null,
      stateVersion: worldState?.stateVersion || 1,
      personalities: COMPANION_PERSONALITIES,
      voices: COMPANION_VOICES,
      presetAvatars: COMPANION_PRESET_AVATARS,
      galleryCategories: COMPANION_GALLERY_CATEGORIES,
      imageProvider: { available: getImageProviderStatus().available, provider: '', note: '' },
      musicProvider: { available: getMusicProviderStatus().available, provider: '', model: '', note: '' },
      ttsProvider: { available: getTtsProviderStatus().available },
    });
  } catch (err) {
    console.error('Companion profile GET error:', err);
    res.status(500).json({ error: 'Failed to load companion profile.' });
  }
});

// Multi-Companion CRUD (no auto-created characters)
app.get('/api/companions', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const companions = await listUserCompanions(req.dbUser!.id);
    res.json({ ok: true, companions });
  } catch {
    res.status(500).json({ error: 'Failed to load companions.' });
  }
});

app.post('/api/companions', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const body = z
      .object({
        companionName: z.string().trim().min(1, 'Companion name is required.').max(60),
        characterAge: z.number().int().min(18, 'Companion must be 18 or older.').max(100),
        gender: z.string().trim().max(30).optional().default(''),
        birthday: z.string().trim().max(60).optional(),
        hometown: z.string().trim().max(80).optional(),
        nicknamePreference: z.string().trim().max(200).optional(),
        hobbies: z.string().trim().max(400).optional(),
        favoriteThings: z.string().trim().max(500).optional(),
        relationshipStage: z.string().trim().max(60).optional(),
        personalityType: z
          .enum(['girlfriend', 'boyfriend', 'best_friend', 'friendly', 'emotional_support', 'romantic_poet', 'custom'])
          .optional(),
        characterStyle: z.enum(['realistic', 'anime', 'cinematic', 'traditional', '3d', 'fantasy']).optional(),
        bodyType: z.string().max(60).optional(),
        skinTone: z.string().max(60).optional(),
        eyeColor: z.string().max(60).optional(),
        hairstyle: z.string().max(100).optional(),
        defaultOutfit: z.string().max(120).optional(),
        appearanceDescription: z.string().max(1000).optional(),
        fictionalBiography: z.string().max(1200).optional(),
        preferredLanguage: z.enum(['auto', 'en', 'ta', 'tanglish']).optional(),
        voiceId: z.enum(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']).optional(),
        avatarUrl: z.string().max(300).optional(),
        customInstructions: z.string().max(2000).optional(),
      })
      .parse(req.body ?? {});
    const created = await createCompanionProfile(req.dbUser!.id, body);
    const companions = await listUserCompanions(req.dbUser!.id);
    res.status(201).json({ ok: true, profile: created, companions });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid companion details.' });
  }
});

app.post('/api/companions/:id/activate', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid companion ID.' });
      return;
    }
    const activated = await activateCompanionProfile(req.dbUser!.id, id);
    if (!activated) {
      res.status(404).json({ error: 'Companion not found.' });
      return;
    }
    const companions = await listUserCompanions(req.dbUser!.id);
    res.json({ ok: true, profile: activated, companions });
  } catch {
    res.status(500).json({ error: 'Failed to switch companion.' });
  }
});

app.delete('/api/companions/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid companion ID.' });
      return;
    }
    const ok = await deleteCompanionProfile(req.dbUser!.id, id);
    if (!ok) {
      res.status(404).json({ error: 'Companion not found.' });
      return;
    }
    const companions = await listUserCompanions(req.dbUser!.id);
    res.json({ ok: true, companions });
  } catch {
    res.status(500).json({ error: 'Failed to delete companion.' });
  }
});

app.put('/api/companion/profile', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.dbUser!.id;
    const patch = companionProfilePatchSchema.parse(req.body ?? {});
    const before = await getOrCreateCompanionProfile(userId);
    const updated = await updateCompanionProfile(userId, patch);
    const [avatarHistory, prefRows] = await Promise.all([
      getCompanionAvatarHistory(updated.id, userId),
      getCompanionPreferences(updated.id, userId),
    ]);
    const preferences: Record<string, string> = {};
    for (const r of prefRows) preferences[r.preferenceKey] = r.preferenceValue;

    let worldState = await listCompanionWorlds(userId, updated.id);
    if (patch.relationshipStage !== undefined) {
      worldState = (await syncRelationshipToActiveWorld(userId, updated.id, patch.relationshipStage)) || worldState;
    }

    const locationChanged =
      before.locationCity.toLowerCase() !== updated.locationCity.toLowerCase() ||
      before.currentLocation.toLowerCase() !== updated.currentLocation.toLowerCase() ||
      before.locationLat !== updated.locationLat ||
      before.locationLon !== updated.locationLon ||
      patch.linkHometownLocation === true;

    let weather = null;
    if (locationChanged || patch.hometown !== undefined) {
      const city = updated.locationCity || updated.currentLocation || updated.hometown;
      weather = await getWeatherForLocation({
        latitude: updated.locationLat,
        longitude: updated.locationLon,
        city,
        state: updated.locationState,
        country: updated.locationCountry,
        timezone: updated.locationTimezone || 'Asia/Kolkata',
        forceRefresh: locationChanged,
      });
    }

    const freshProfile = patch.relationshipStage !== undefined ? await getOrCreateCompanionProfile(userId) : updated;

    res.json({
      profile: freshProfile,
      avatarHistory,
      preferences,
      weather,
      worlds: worldState?.worlds || [],
      activeWorldId: worldState?.activeWorldId || null,
      activeWorld: worldState?.activeWorld || null,
      stateVersion: worldState?.stateVersion || 1,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid companion profile update.' });
  }
});

app.put('/api/companion/preferences', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const entries = z.record(z.string().min(1).max(64), z.string().max(500)).parse(req.body ?? {});
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const rows = await upsertCompanionPreferences(profile.id, req.dbUser!.id, entries);
    const preferences: Record<string, string> = {};
    for (const r of rows) preferences[r.preferenceKey] = r.preferenceValue;
    res.json({ preferences });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid preferences payload.' });
  }
});

// Persist user-uploaded media message (photo, GIF, video, audio) directly inside companion chat history
app.post('/api/companion/messages/media', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const body = z
      .object({
        conversationId: z.number().int().positive().nullable().optional(),
        role: z.enum(['user', 'assistant']).optional(),
        content: z.string().max(4000).optional(),
        galleryItemId: z.number().int().positive().optional(),
        mediaType: z.enum(['image', 'video', 'audio']),
        replyTo: z
          .object({
            id: z.number().int(),
            role: z.enum(['user', 'assistant']),
            content: z.string().max(240),
          })
          .nullable()
          .optional(),
      })
      .parse(req.body ?? {});

    let convId = body.conversationId ?? null;
    if (convId) {
      const [conv] = await db
        .select({ id: conversations.id })
        .from(conversations)
        .where(and(eq(conversations.id, convId), eq(conversations.userId, req.dbUser!.id)))
        .limit(1);
      if (!conv) convId = null;
    }
    if (!convId) {
      const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
      const [createdConv] = await db
        .insert(conversations)
        .values({
          userId: req.dbUser!.id,
          title: `Chat with ${profile.companionName}`,
          assistantType: 'companion',
          mode: 'instant',
          model: 'helium-companion',
        })
        .returning({ id: conversations.id });
      convId = createdConv.id;
    }

    let items: unknown[] = [];
    if (body.galleryItemId) {
      const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
      const allItems = await listCompanionGallery({
        userId: req.dbUser!.id,
        companionId: profile.id,
      });
      const match = allItems.find((it) => it.id === body.galleryItemId);
      if (match) items = [match];
    }

    const attachmentMeta = {
      type: 'companion_media',
      mediaType: body.mediaType,
      items,
      ...(body.replyTo ? { replyTo: body.replyTo } : {}),
    };

    const [saved] = await db
      .insert(messages)
      .values({
        conversationId: convId,
        userId: req.dbUser!.id,
        role: body.role || 'user',
        content: (body.content || '').trim(),
        status: 'completed',
        model: 'user-media',
        mode: 'instant',
        attachmentMetaJson: attachmentMeta,
      })
      .returning();

    await db
      .update(conversations)
      .set({ updatedAt: new Date() })
      .where(eq(conversations.id, convId));

    res.status(201).json({ conversationId: convId, message: saved });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save media message.' });
  }
});

// Private Chat Wallpaper ("My Phone Gallery") — preserves original faces & image quality, zero AI/paid APIs
const wallpaperUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

const wallpaperSettingsSchema = z.object({
  enabled: z.boolean().optional(),
  scale: z.number().min(1).max(3).optional(),
  posX: z.number().min(0).max(100).optional(),
  posY: z.number().min(0).max(100).optional(),
  blur: z.number().min(0).max(20).optional(),
  dim: z.number().min(0).max(85).optional(),
});

function parseWallpaperPrefs(prefsMap: Record<string, string>) {
  const hasImage = Boolean(prefsMap.chatWallpaperKey);
  try {
    const raw = prefsMap.chatWallpaperSettings ? JSON.parse(prefsMap.chatWallpaperSettings) : {};
    return {
      enabled: raw.enabled !== false && hasImage,
      hasImage,
      scale: Number.isFinite(Number(raw.scale)) ? Math.min(3, Math.max(1, Number(raw.scale))) : 1,
      posX: Number.isFinite(Number(raw.posX)) ? Math.min(100, Math.max(0, Number(raw.posX))) : 50,
      posY: Number.isFinite(Number(raw.posY)) ? Math.min(100, Math.max(0, Number(raw.posY))) : 50,
      blur: Number.isFinite(Number(raw.blur)) ? Math.min(20, Math.max(0, Number(raw.blur))) : 0,
      dim: Number.isFinite(Number(raw.dim)) ? Math.min(85, Math.max(0, Number(raw.dim))) : 28,
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
    };
  } catch {
    return { enabled: hasImage, hasImage, scale: 1, posX: 50, posY: 50, blur: 0, dim: 28 };
  }
}

app.get('/api/companion/wallpaper', requireAuth, async (req: AuthRequest, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const prefsRows = await getCompanionPreferences(profile.id, req.dbUser!.id);
    const prefsMap: Record<string, string> = {};
    for (const r of prefsRows) prefsMap[r.preferenceKey] = r.preferenceValue;
    const settings = parseWallpaperPrefs(prefsMap);
    const v = settings.updatedAt ? encodeURIComponent(settings.updatedAt) : '1';
    res.json({
      settings,
      fileUrl: settings.hasImage ? `/api/companion/wallpaper/file?v=${v}` : null,
    });
  } catch {
    res.status(500).json({ error: 'Failed to load chat wallpaper settings.' });
  }
});

app.post(
  '/api/companion/wallpaper/upload',
  requireAuth,
  wallpaperUpload.single('file'),
  async (req: AuthRequest, res: Response) => {
    try {
      const file = req.file;
      if (!file || !file.buffer || file.buffer.length === 0) {
        res.status(400).json({ error: 'Please choose an image from your phone gallery.' });
        return;
      }
      const detectedMime = detectMediaMimeFromBytes(file.buffer, file.mimetype || '');
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(detectedMime)) {
        res.status(400).json({ error: 'Only PNG, JPEG, or WebP photos can be used as wallpaper.' });
        return;
      }
      const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
      const storageKey = `wallpaper_u${req.dbUser!.id}_c${profile.id}`;
      const ok = await saveRawCompanionBlob(req.dbUser!.id, storageKey, detectedMime, file.buffer);
      if (!ok) {
        res.status(400).json({ error: 'Wallpaper image is empty or exceeds the maximum size (15 MB).' });
        return;
      }
      const rawSettings = {
        enabled: true,
        scale: Math.min(3, Math.max(1, Number(req.body?.scale) || 1)),
        posX: Math.min(100, Math.max(0, Number.isFinite(Number(req.body?.posX)) ? Number(req.body.posX) : 50)),
        posY: Math.min(100, Math.max(0, Number.isFinite(Number(req.body?.posY)) ? Number(req.body.posY) : 50)),
        blur: Math.min(20, Math.max(0, Number(req.body?.blur) || 0)),
        dim: Math.min(85, Math.max(0, Number.isFinite(Number(req.body?.dim)) ? Number(req.body.dim) : 28)),
        updatedAt: new Date().toISOString(),
      };
      await upsertCompanionPreferences(profile.id, req.dbUser!.id, {
        chatWallpaperKey: storageKey,
        chatWallpaperMime: detectedMime,
        chatWallpaperSettings: JSON.stringify(rawSettings),
      });
      res.status(201).json({
        settings: { ...rawSettings, hasImage: true },
        fileUrl: `/api/companion/wallpaper/file?v=${encodeURIComponent(rawSettings.updatedAt)}`,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save wallpaper.' });
    }
  }
);

app.put('/api/companion/wallpaper/settings', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const patch = wallpaperSettingsSchema.parse(req.body ?? {});
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const prefsRows = await getCompanionPreferences(profile.id, req.dbUser!.id);
    const prefsMap: Record<string, string> = {};
    for (const r of prefsRows) prefsMap[r.preferenceKey] = r.preferenceValue;
    const current = parseWallpaperPrefs(prefsMap);
    const next = {
      enabled: patch.enabled !== undefined ? patch.enabled : current.enabled,
      scale: patch.scale ?? current.scale,
      posX: patch.posX ?? current.posX,
      posY: patch.posY ?? current.posY,
      blur: patch.blur ?? current.blur,
      dim: patch.dim ?? current.dim,
      updatedAt: new Date().toISOString(),
    };
    await upsertCompanionPreferences(profile.id, req.dbUser!.id, {
      chatWallpaperSettings: JSON.stringify(next),
    });
    res.json({
      settings: { ...next, hasImage: current.hasImage },
      fileUrl: current.hasImage ? `/api/companion/wallpaper/file?v=${encodeURIComponent(next.updatedAt)}` : null,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update wallpaper settings.' });
  }
});

app.post('/api/companion/wallpaper/from-gallery', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      galleryItemId: z.number().int().positive(),
      scale: z.number().min(1).max(3).optional(),
      posX: z.number().min(0).max(100).optional(),
      posY: z.number().min(0).max(100).optional(),
      blur: z.number().min(0).max(20).optional(),
      dim: z.number().min(0).max(85).optional(),
    });
    const body = schema.parse(req.body ?? {});
    const found = await readCompanionGalleryFile(req.dbUser!.id, body.galleryItemId);
    if (!found || !found.bytes || found.bytes.length === 0) {
      res.status(404).json({ error: 'Selected gallery image is missing from persistent storage.' });
      return;
    }
    const detectedMime = detectMediaMimeFromBytes(found.bytes, found.mimeType || '');
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(detectedMime)) {
      res.status(400).json({ error: 'Only PNG, JPEG, or WebP photos from your gallery can be used as wallpaper.' });
      return;
    }
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const storageKey = `wallpaper_u${req.dbUser!.id}_c${profile.id}`;
    const ok = await saveRawCompanionBlob(req.dbUser!.id, storageKey, detectedMime, found.bytes);
    if (!ok) {
      res.status(400).json({ error: 'Selected image exceeds the maximum wallpaper size.' });
      return;
    }
    const rawSettings = {
      enabled: true,
      scale: body.scale ?? 1,
      posX: body.posX ?? 50,
      posY: body.posY ?? 50,
      blur: body.blur ?? 0,
      dim: body.dim ?? 28,
      updatedAt: new Date().toISOString(),
    };
    await upsertCompanionPreferences(profile.id, req.dbUser!.id, {
      chatWallpaperKey: storageKey,
      chatWallpaperMime: detectedMime,
      chatWallpaperSettings: JSON.stringify(rawSettings),
    });
    res.status(201).json({
      settings: { ...rawSettings, hasImage: true },
      fileUrl: `/api/companion/wallpaper/file?v=${encodeURIComponent(rawSettings.updatedAt)}`,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to apply gallery wallpaper.' });
  }
});

app.get('/api/companion/wallpaper/file', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const prefsRows = await getCompanionPreferences(profile.id, req.dbUser!.id);
    const prefsMap: Record<string, string> = {};
    for (const r of prefsRows) prefsMap[r.preferenceKey] = r.preferenceValue;
    const storageKey = prefsMap.chatWallpaperKey;
    if (!storageKey) {
      res.status(404).json({ error: 'No custom wallpaper set.' });
      return;
    }
    const found = await readRawCompanionBlob(req.dbUser!.id, storageKey);
    if (!found) {
      res.status(404).json({ error: 'Wallpaper file not found.' });
      return;
    }
    res.setHeader('Content-Type', found.mimeType || prefsMap.chatWallpaperMime || 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(found.bytes);
  } catch {
    res.status(500).json({ error: 'Failed to load wallpaper file.' });
  }
});

app.delete('/api/companion/wallpaper', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const storageKey = `wallpaper_u${req.dbUser!.id}_c${profile.id}`;
    await deleteRawCompanionBlob(req.dbUser!.id, storageKey);
    await upsertCompanionPreferences(profile.id, req.dbUser!.id, {
      chatWallpaperKey: '',
      chatWallpaperMime: '',
      chatWallpaperSettings: JSON.stringify({
        enabled: false,
        scale: 1,
        posX: 50,
        posY: 50,
        blur: 0,
        dim: 28,
        updatedAt: new Date().toISOString(),
      }),
    });
    res.json({
      reset: true,
      settings: { enabled: false, hasImage: false, scale: 1, posX: 50, posY: 50, blur: 0, dim: 28 },
      fileUrl: null,
    });
  } catch {
    res.status(500).json({ error: 'Failed to reset wallpaper.' });
  }
});

app.get('/api/companion/world', requireAuth, async (req: AuthRequest, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const state = await listCompanionWorlds(req.dbUser!.id, profile.id);
    const active = state?.activeWorld;
    res.json({
      ok: true,
      companionId: profile.id,
      activeWorldId: state?.activeWorldId || null,
      world: active
        ? {
            homeSetting: active.homeSetting || active.homeSummary,
            activeOutfit: active.activeOutfit,
            wardrobeItems: active.wardrobeItems,
            vehicle: active.vehicle,
            currentScene: active.currentScene,
            currentDateScenario: active.currentDateScenario,
            storyArcNote: active.storyArcNote,
          }
        : {
            homeSetting: '',
            activeOutfit: '',
            wardrobeItems: [],
            vehicle: '',
            currentScene: '',
            currentDateScenario: '',
            storyArcNote: '',
          },
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load Dream World state.' });
  }
});

app.put('/api/companion/world', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const patch = z
      .object({
        homeSetting: z.string().max(240).optional(),
        activeOutfit: z.string().max(160).optional(),
        wardrobeItems: z.array(z.string().min(1).max(80)).max(16).optional(),
        vehicle: z.string().max(120).optional(),
        currentScene: z.string().max(200).optional(),
        currentDateScenario: z.string().max(200).optional(),
        storyArcNote: z.string().max(500).optional(),
      })
      .parse(req.body ?? {});
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const synced = await syncDreamWorldPatchToActiveWorld(req.dbUser!.id, profile.id, patch);
    const active = synced?.activeWorld;
    res.json({
      ok: true,
      companionId: profile.id,
      activeWorld: active || null,
      world: active
        ? {
            homeSetting: active.homeSetting || active.homeSummary,
            activeOutfit: active.activeOutfit,
            wardrobeItems: active.wardrobeItems,
            vehicle: active.vehicle,
            currentScene: active.currentScene,
            currentDateScenario: active.currentDateScenario,
            storyArcNote: active.storyArcNote,
          }
        : await saveDreamWorldState(profile.id, req.dbUser!.id, patch),
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid Dream World payload.' });
  }
});

// ---------------- AUTHORITATIVE MULTI-WORLD CRUD ----------------

const companionWorldPayloadSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  description: z.string().max(300).optional(),
  relationshipStatus: z.enum(['friend', 'dating', 'engaged', 'married']).optional(),
  weddingDate: z.string().max(40).optional(),
  anniversary: z.string().max(40).optional(),
  spouseName: z.string().max(60).optional(),
  honeymoonNotes: z.string().max(400).optional(),
  romanceMode: z
    .enum([
      'cute',
      'deep',
      'dark',
      'passionate',
      'midnight',
      'bold',
      'poetic',
      'shy',
      'married',
      'honeymoon',
    ])
    .optional(),
  childrenPresent: z.boolean().optional(),
  homeSummary: z.string().max(300).optional(),
  homeSetting: z.string().max(240).optional(),
  location: z.string().max(120).optional(),
  activeOutfit: z.string().max(160).optional(),
  wardrobeItems: z.array(z.string().min(1).max(80)).max(16).optional(),
  vehicle: z.string().max(120).optional(),
  currentScene: z.string().max(200).optional(),
  currentDateScenario: z.string().max(200).optional(),
  storyArcNote: z.string().max(500).optional(),
  education: z.string().max(200).optional(),
  occupation: z.string().max(120).optional(),
  workplace: z.string().max(140).optional(),
  workingHours: z.string().max(100).optional(),
  dailyRoutineNote: z.string().max(300).optional(),
  monthlyBudgetNote: z.string().max(240).optional(),
  savingsGoal: z.string().max(240).optional(),
  romanticMemories: z.string().max(600).optional(),
  travelPlan: z.string().max(300).optional(),
  upcomingCelebration: z.string().max(240).optional(),
  futurePlans: z.string().max(400).optional(),
  wellnessNote: z.string().max(240).optional(),
  socialCircleNote: z.string().max(240).optional(),
  simulationMode: z.enum(['realtime', 'accelerated', 'manual', 'paused']).optional(),
  autoMediaFrequency: z.enum(['off', 'occasionally', 'frequently', 'major_events']).optional(),
  children: z
    .array(
      z.object({
        id: z.string().max(40).optional(),
        name: z.string().min(1).max(60),
        gender: z.enum(['girl', 'boy', 'child']).optional(),
        birthday: z.string().max(30).optional(),
        age: z.number().int().min(0).max(35).optional(),
        stage: z
          .enum(['preschool', 'lkg', 'ukg', 'primary', 'middle', 'high', 'higher_secondary', 'college', 'career'])
          .optional(),
        schoolName: z.string().max(120).optional(),
        classSection: z.string().max(40).optional(),
        subjects: z.string().max(200).optional(),
        teacherNotes: z.string().max(200).optional(),
        goals: z.string().max(200).optional(),
      })
    )
    .max(8)
    .optional(),
  timeline: z
    .array(
      z.object({
        id: z.string().max(40).optional(),
        date: z.string().max(30).optional(),
        category: z
          .enum([
            'marriage',
            'romance',
            'family',
            'child',
            'education',
            'career',
            'home',
            'travel',
            'celebration',
            'milestone',
          ])
          .optional(),
        title: z.string().min(1).max(100),
        details: z.string().max(400).optional(),
        createdAt: z.string().max(40).optional(),
      })
    )
    .max(80)
    .optional(),
  setActive: z.boolean().optional(),
});

app.get('/api/companion/worlds', requireAuth, async (req: AuthRequest, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const state = await listCompanionWorlds(req.dbUser!.id, profile.id);
    if (!state) {
      res.status(404).json({ error: 'Companion not found.' });
      return;
    }
    res.json({ ok: true, companionId: profile.id, ...state });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load saved Worlds.' });
  }
});

app.post('/api/companion/worlds', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const body = companionWorldPayloadSchema.parse(req.body ?? {});
    const { setActive = true, ...worldInput } = body;
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const result = await createCompanionWorld(
      req.dbUser!.id,
      profile.id,
      worldInput as Partial<import('./src/server/companion-worlds.ts').CompanionWorld>,
      setActive
    );
    if (!result) {
      res.status(404).json({ error: 'Companion not found.' });
      return;
    }
    const freshProfile = await getOrCreateCompanionProfile(req.dbUser!.id);
    res.status(201).json({ ok: true, companionId: profile.id, profile: freshProfile, ...result });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid World payload.' });
  }
});

app.put('/api/companion/worlds/:worldId', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const worldId = String(req.params.worldId || '').trim();
    if (!worldId) {
      res.status(400).json({ error: 'World ID is required.' });
      return;
    }
    const body = companionWorldPayloadSchema.parse(req.body ?? {});
    const { setActive: _ignored, ...worldPatch } = body;
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const result = await updateCompanionWorld(
      req.dbUser!.id,
      profile.id,
      worldId,
      worldPatch as Partial<import('./src/server/companion-worlds.ts').CompanionWorld>
    );
    if (!result) {
      res.status(404).json({ error: 'Saved World not found.' });
      return;
    }
    const freshProfile = await getOrCreateCompanionProfile(req.dbUser!.id);
    res.json({ ok: true, companionId: profile.id, profile: freshProfile, ...result });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid World update payload.' });
  }
});

app.post('/api/companion/worlds/:worldId/activate', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const worldId = String(req.params.worldId || '').trim();
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const result = await activateCompanionWorld(req.dbUser!.id, profile.id, worldId);
    if (!result) {
      res.status(404).json({ error: 'Saved World not found.' });
      return;
    }
    const freshProfile = await getOrCreateCompanionProfile(req.dbUser!.id);
    res.json({ ok: true, companionId: profile.id, profile: freshProfile, ...result });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to activate World.' });
  }
});

app.delete('/api/companion/worlds/:worldId', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const worldId = String(req.params.worldId || '').trim();
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const result = await deleteCompanionWorld(req.dbUser!.id, profile.id, worldId);
    if (!result) {
      res.status(404).json({ error: 'Saved World not found.' });
      return;
    }
    if ('error' in result) {
      res.status(400).json({ error: result.error });
      return;
    }
    const freshProfile = await getOrCreateCompanionProfile(req.dbUser!.id);
    res.json({ ok: true, companionId: profile.id, profile: freshProfile, ...result });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete World.' });
  }
});

// ---------------- PERSISTENT FAMILY & HUMAN LIFE ENGINE ----------------

const lifeChildSchema = z.object({
  id: z.string().max(40).optional(),
  name: z.string().min(1).max(60),
  gender: z.enum(['girl', 'boy', 'child']).optional(),
  birthday: z.string().max(30).optional(),
  age: z.number().int().min(0).max(35).optional(),
  stage: z
    .enum(['preschool', 'lkg', 'ukg', 'primary', 'middle', 'high', 'higher_secondary', 'college', 'career'])
    .optional(),
  schoolName: z.string().max(120).optional(),
  classSection: z.string().max(40).optional(),
  subjects: z.string().max(200).optional(),
  teacherNotes: z.string().max(200).optional(),
  goals: z.string().max(200).optional(),
});

const lifeTimelineEventSchema = z.object({
  id: z.string().max(40).optional(),
  date: z.string().max(30).optional(),
  category: z
    .enum([
      'marriage',
      'romance',
      'family',
      'child',
      'education',
      'career',
      'home',
      'travel',
      'celebration',
      'milestone',
    ])
    .optional(),
  title: z.string().min(1).max(100),
  details: z.string().max(400).optional(),
  createdAt: z.string().max(40).optional(),
});

app.get('/api/companion/life', requireAuth, async (req: AuthRequest, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const [rows, worldState] = await Promise.all([
      getCompanionPreferences(profile.id, req.dbUser!.id),
      listCompanionWorlds(req.dbUser!.id, profile.id),
    ]);
    const prefsMap: Record<string, string> = {};
    for (const r of rows) prefsMap[r.preferenceKey] = r.preferenceValue;
    res.json({
      ok: true,
      companionId: profile.id,
      activeWorldId: worldState?.activeWorldId || null,
      life: worldState?.activeWorld ? worldToDreamLifeState(worldState.activeWorld) : parseDreamLifeState(prefsMap),
      canUndo: Boolean(prefsMap[DREAM_LIFE_UNDO_PREF_KEY]),
      paidBudgetInr: 0,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load life state.' });
  }
});

app.put('/api/companion/life', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const patch = z
      .object({
        relationshipStatus: z.enum(['single', 'dating', 'engaged', 'married']).optional(),
        weddingDate: z.string().max(40).optional(),
        anniversary: z.string().max(40).optional(),
        spouseName: z.string().max(60).optional(),
        honeymoonNotes: z.string().max(300).optional(),
        romanceMode: z
          .enum([
            'cute',
            'deep',
            'dark',
            'passionate',
            'midnight',
            'bold',
            'poetic',
            'shy',
            'married',
            'honeymoon',
          ])
          .optional(),
        childrenPresent: z.boolean().optional(),
        occupation: z.string().max(100).optional(),
        workplace: z.string().max(120).optional(),
        workingHours: z.string().max(80).optional(),
        education: z.string().max(160).optional(),
        homeSummary: z.string().max(240).optional(),
        dailyRoutineNote: z.string().max(240).optional(),
        monthlyBudgetNote: z.string().max(200).optional(),
        savingsGoal: z.string().max(200).optional(),
        wellnessNote: z.string().max(200).optional(),
        socialCircleNote: z.string().max(200).optional(),
        upcomingCelebration: z.string().max(160).optional(),
        travelPlan: z.string().max(200).optional(),
        simulationMode: z.enum(['realtime', 'accelerated', 'manual', 'paused']).optional(),
        autoMediaFrequency: z.enum(['off', 'occasionally', 'frequently', 'major_events']).optional(),
        children: z.array(lifeChildSchema).max(8).optional(),
        timeline: z.array(lifeTimelineEventSchema).max(60).optional(),
      })
      .parse(req.body ?? {});

    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const synced = await syncDreamLifePatchToActiveWorld(
      req.dbUser!.id,
      profile.id,
      patch as Partial<ReturnType<typeof parseDreamLifeState>>
    );
    if (!synced || !synced.activeWorld) {
      res.status(404).json({ error: 'Active World not found.' });
      return;
    }

    res.json({
      ok: true,
      companionId: profile.id,
      activeWorldId: synced.activeWorldId,
      activeWorld: synced.activeWorld,
      life: worldToDreamLifeState(synced.activeWorld),
      canUndo: true,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid life state payload.' });
  }
});

app.post('/api/companion/life/undo', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const rows = await getCompanionPreferences(profile.id, req.dbUser!.id);
    const prefsMap: Record<string, string> = {};
    for (const r of rows) prefsMap[r.preferenceKey] = r.preferenceValue;
    const prevRaw = prefsMap[DREAM_LIFE_UNDO_PREF_KEY];
    if (!prevRaw) {
      res.status(404).json({ error: 'No previous life state available to undo.' });
      return;
    }
    const restored = parseDreamLifeState({ [DREAM_LIFE_PREF_KEY]: prevRaw });
    const synced = await syncDreamLifePatchToActiveWorld(req.dbUser!.id, profile.id, restored);
    await upsertCompanionPreferences(profile.id, req.dbUser!.id, {
      [DREAM_LIFE_UNDO_PREF_KEY]: '',
    });
    res.json({
      ok: true,
      activeWorld: synced?.activeWorld || null,
      life: synced?.activeWorld ? worldToDreamLifeState(synced.activeWorld) : restored,
      canUndo: false,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Undo failed.' });
  }
});

app.post('/api/companion/life/timeline', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const event = lifeTimelineEventSchema.parse(req.body ?? {});
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const worldState = await listCompanionWorlds(req.dbUser!.id, profile.id);
    if (!worldState || !worldState.activeWorld || !worldState.activeWorldId) {
      res.status(404).json({ error: 'Active World not found.' });
      return;
    }
    const newEvent = {
      id: crypto.randomUUID().slice(0, 8),
      date: event.date || new Date().toISOString().slice(0, 10),
      category: event.category || 'milestone',
      title: event.title.trim().slice(0, 100),
      details: (event.details || '').trim().slice(0, 400),
      createdAt: new Date().toISOString(),
    };
    const nextTimeline = [...worldState.activeWorld.timeline.slice(-79), newEvent];
    const synced = await updateCompanionWorld(req.dbUser!.id, profile.id, worldState.activeWorldId, {
      timeline: nextTimeline,
    });
    res.status(201).json({
      ok: true,
      event: newEvent,
      activeWorld: synced?.activeWorld || null,
      life: synced?.activeWorld ? worldToDreamLifeState(synced.activeWorld) : undefined,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid timeline event.' });
  }
});

app.delete('/api/companion/life/timeline/:eventId', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const eventId = String(req.params.eventId || '').trim();
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const worldState = await listCompanionWorlds(req.dbUser!.id, profile.id);
    if (!worldState || !worldState.activeWorld || !worldState.activeWorldId) {
      res.status(404).json({ error: 'Active World not found.' });
      return;
    }
    const synced = await updateCompanionWorld(req.dbUser!.id, profile.id, worldState.activeWorldId, {
      timeline: worldState.activeWorld.timeline.filter((e) => e.id !== eventId),
    });
    res.json({
      ok: true,
      activeWorld: synced?.activeWorld || null,
      life: synced?.activeWorld ? worldToDreamLifeState(synced.activeWorld) : undefined,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Could not delete event.' });
  }
});

app.get('/api/companion/weather', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const city = profile.locationCity || profile.currentLocation || profile.hometown;
    const weather = await getWeatherForLocation({
      latitude: profile.locationLat,
      longitude: profile.locationLon,
      city,
      state: profile.locationState,
      country: profile.locationCountry,
      timezone: profile.locationTimezone || 'Asia/Kolkata',
      forceRefresh,
    });
    res.json({
      weather,
      location: {
        hometown: profile.hometown,
        currentLocation: profile.currentLocation,
        city: profile.locationCity,
        state: profile.locationState,
        country: profile.locationCountry,
        latitude: profile.locationLat,
        longitude: profile.locationLon,
        timezone: profile.locationTimezone,
      },
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Weather lookup failed.' });
  }
});

app.put('/api/companion/location', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      currentLocation: z.string().min(1).max(120).optional(),
      city: z.string().min(1).max(80),
      state: z.string().max(80).optional(),
      country: z.string().max(80).optional(),
      latitude: z.number().min(-90).max(90).nullable().optional(),
      longitude: z.number().min(-180).max(180).nullable().optional(),
      timezone: z.string().max(64).optional(),
      linkHometownLocation: z.boolean().optional(),
    });
    const body = schema.parse(req.body ?? {});

    let lat = body.latitude ?? null;
    let lon = body.longitude ?? null;
    let city = body.city.trim();
    let state = (body.state ?? '').trim();
    let country = (body.country ?? '').trim();
    let timezone = (body.timezone ?? '').trim();

    if (lat === null || lon === null) {
      const matches = await searchLocations(city);
      if (matches.length > 0) {
        lat = matches[0].latitude;
        lon = matches[0].longitude;
        city = matches[0].city;
        state = state || matches[0].state;
        country = country || matches[0].country;
        timezone = timezone || matches[0].timezone;
      }
    }

    const { previous, updated } = await updateCompanionLocation(req.dbUser!.id, {
      currentLocation: body.currentLocation?.trim() || city,
      city,
      state,
      country: country || 'India',
      latitude: lat,
      longitude: lon,
      timezone: timezone || 'Asia/Kolkata',
    });

    if (typeof body.linkHometownLocation === 'boolean') {
      await upsertCompanionPreferences(updated.id, req.dbUser!.id, {
        linkHometownLocation: body.linkHometownLocation ? 'true' : 'false',
      });
    }
    const prefRows = await getCompanionPreferences(updated.id, req.dbUser!.id);
    const preferences: Record<string, string> = {};
    for (const r of prefRows) preferences[r.preferenceKey] = r.preferenceValue;

    const weather = await getWeatherForLocation({
      latitude: updated.locationLat,
      longitude: updated.locationLon,
      city: updated.locationCity,
      state: updated.locationState,
      country: updated.locationCountry,
      timezone: updated.locationTimezone,
      forceRefresh: true,
    });

    res.json({
      profile: updated,
      weather,
      preferences,
      previousCity: previous.locationCity || previous.currentLocation || previous.hometown,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update companion location.' });
  }
});

app.post('/api/companion/avatar/upload', requireAuth, avatarUpload.single('avatar'), async (req: AuthRequest, res: Response) => {
  try {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Please select an image file to upload.' });
      return;
    }
    const allowed: Array<'image/png' | 'image/jpeg' | 'image/webp'> = ['image/png', 'image/jpeg', 'image/webp'];
    if (!allowed.includes(file.mimetype as 'image/png' | 'image/jpeg' | 'image/webp')) {
      res.status(400).json({ error: 'Only PNG, JPEG, and WebP avatar images are allowed.' });
      return;
    }
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const avatar = await saveCompanionAvatarBytes({
      userId: req.dbUser!.id,
      companionId: profile.id,
      bytes: file.buffer,
      mimeType: file.mimetype as 'image/png' | 'image/jpeg' | 'image/webp',
      source: 'upload',
    });
    const avatarHistory = await getCompanionAvatarHistory(profile.id, req.dbUser!.id);
    res.status(201).json({ avatar, avatarHistory });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Avatar upload failed.' });
  }
});

app.post('/api/companion/avatar/generate', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { prompt } = z.object({ prompt: z.string().min(3).max(400) }).parse(req.body ?? {});
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const result = await generateCompanionAvatar({
      userId: req.dbUser!.id,
      companionId: profile.id,
      prompt,
    });
    if (!result.ok) {
      res.status(503).json(result);
      return;
    }
    const avatarHistory = await getCompanionAvatarHistory(profile.id, req.dbUser!.id);
    res.status(201).json({ ok: true, avatar: result.avatar, avatarHistory });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid avatar generation request.' });
  }
});

app.get('/api/companion/avatars/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid avatar ID.' });
      return;
    }
    const file = await readCompanionAvatarFile(req.dbUser!.id, id);
    if (!file) {
      res.status(404).json({ error: 'Avatar not found.' });
      return;
    }
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(file.bytes);
  } catch {
    res.status(500).json({ error: 'Failed to load avatar.' });
  }
});

app.delete('/api/companion/avatars/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid avatar ID.' });
      return;
    }
    const deleted = await deleteCompanionAvatar(req.dbUser!.id, id);
    if (!deleted) {
      res.status(404).json({ error: 'Avatar not found.' });
      return;
    }
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const avatarHistory = await getCompanionAvatarHistory(profile.id, req.dbUser!.id);
    res.json({ deleted: true, profile, avatarHistory });
  } catch {
    res.status(500).json({ error: 'Failed to delete avatar.' });
  }
});

app.get('/api/companion/conversations', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.userId, req.dbUser!.id), eq(conversations.assistantType, 'companion')))
      .orderBy(desc(conversations.updatedAt))
      .limit(50);
    res.json({ conversations: rows });
  } catch {
    res.status(500).json({ error: 'Failed to load companion conversations.' });
  }
});

app.delete('/api/companion/conversations/all', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await db
      .delete(conversations)
      .where(and(eq(conversations.userId, req.dbUser!.id), eq(conversations.assistantType, 'companion')));
    res.json({ cleared: true });
  } catch {
    res.status(500).json({ error: 'Failed to delete companion conversations.' });
  }
});

app.post('/api/companion/reset-settings', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const updated = await updateCompanionProfile(req.dbUser!.id, { ...BLANK_COMPANION_SETTINGS });
    const [familyMembers, characterMemories] = await Promise.all([
      getCompanionFamilyProfiles(updated.id, req.dbUser!.id),
      getCompanionCharacterMemories(updated.id, req.dbUser!.id),
    ]);
    res.json({ profile: updated, familyMembers, characterMemories });
  } catch {
    res.status(500).json({ error: 'Failed to reset companion settings.' });
  }
});

// Fictional Family Profiles CRUD
app.post('/api/companion/family', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      relation: z.enum(['mother', 'father', 'brother', 'sister', 'grandparent', 'friend', 'home']),
      name: z.string().min(1).max(80),
      age: z.number().int().min(1).max(110).nullable().optional(),
      description: z.string().max(600).optional(),
      appearanceNotes: z.string().max(600).optional(),
    });
    const body = schema.parse(req.body ?? {});
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    await upsertFamilyMember({ userId: req.dbUser!.id, companionId: profile.id, ...body });
    const familyMembers = await getCompanionFamilyProfiles(profile.id, req.dbUser!.id);
    res.status(201).json({ familyMembers });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid family member data.' });
  }
});

app.put('/api/companion/family/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid family member ID.' });
      return;
    }
    const schema = z.object({
      relation: z.enum(['mother', 'father', 'brother', 'sister', 'grandparent', 'friend', 'home']),
      name: z.string().min(1).max(80),
      age: z.number().int().min(1).max(110).nullable().optional(),
      description: z.string().max(600).optional(),
      appearanceNotes: z.string().max(600).optional(),
      referenceMediaId: z.number().int().nullable().optional(),
    });
    const body = schema.parse(req.body ?? {});
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    await upsertFamilyMember({ userId: req.dbUser!.id, companionId: profile.id, id, ...body });
    const familyMembers = await getCompanionFamilyProfiles(profile.id, req.dbUser!.id);
    res.json({ familyMembers });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid family update.' });
  }
});

app.delete('/api/companion/family/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid ID.' });
      return;
    }
    await deleteFamilyMember(req.dbUser!.id, id);
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const familyMembers = await getCompanionFamilyProfiles(profile.id, req.dbUser!.id);
    res.json({ familyMembers });
  } catch {
    res.status(500).json({ error: 'Failed to delete family member.' });
  }
});

// Separate Fictional Character Memories CRUD
app.get('/api/companion/character-memories', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const memoriesList = await getCompanionCharacterMemories(profile.id, req.dbUser!.id);
    res.json({ characterMemories: memoriesList });
  } catch {
    res.status(500).json({ error: 'Failed to load character memories.' });
  }
});

app.post('/api/companion/character-memories', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { category, content } = z
      .object({
        category: z.enum(['family', 'hobby', 'favorite', 'story', 'appearance', 'date']).default('story'),
        content: z.string().min(2).max(500),
      })
      .parse(req.body ?? {});
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    await db.insert(companionCharacterMemories).values({
      companionId: profile.id,
      userId: req.dbUser!.id,
      category,
      content: content.trim(),
      source: 'manual',
    });
    const characterMemories = await getCompanionCharacterMemories(profile.id, req.dbUser!.id);
    res.status(201).json({ characterMemories });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid character memory.' });
  }
});

app.put('/api/companion/character-memories/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const body = z
      .object({ content: z.string().min(2).max(500).optional(), isActive: z.boolean().optional() })
      .parse(req.body ?? {});
    await db
      .update(companionCharacterMemories)
      .set({
        ...(body.content !== undefined ? { content: body.content.trim() } : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(companionCharacterMemories.id, id), eq(companionCharacterMemories.userId, req.dbUser!.id)));
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const characterMemories = await getCompanionCharacterMemories(profile.id, req.dbUser!.id);
    res.json({ characterMemories });
  } catch {
    res.status(400).json({ error: 'Invalid character memory update.' });
  }
});

app.delete('/api/companion/character-memories/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    await db
      .delete(companionCharacterMemories)
      .where(and(eq(companionCharacterMemories.id, id), eq(companionCharacterMemories.userId, req.dbUser!.id)));
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const characterMemories = await getCompanionCharacterMemories(profile.id, req.dbUser!.id);
    res.json({ characterMemories });
  } catch {
    res.status(500).json({ error: 'Failed to delete character memory.' });
  }
});

// Private Companion Gallery CRUD
app.get('/api/companion/gallery', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const category = typeof req.query.category === 'string' ? req.query.category : null;
    const search = typeof req.query.search === 'string' ? req.query.search : null;
    const date = typeof req.query.date === 'string' ? req.query.date : null;
    const archive = typeof req.query.archive === 'string' ? req.query.archive : null;
    const favoritesOnly = req.query.favoritesOnly === 'true';
    const [items, stats] = await Promise.all([
      listCompanionGallery({
        userId: req.dbUser!.id,
        companionId: profile.id,
        category,
        search,
        date,
        archive,
        favoritesOnly,
      }),
      getCompanionGalleryStats(req.dbUser!.id, profile.id),
    ]);
    res.json({
      items,
      stats,
      categories: COMPANION_GALLERY_CATEGORIES,
      imageProvider: { available: getImageProviderStatus().available, provider: '', note: '' },
      musicProvider: { available: getMusicProviderStatus().available, provider: '', model: '', note: '' },
    });
  } catch {
    res.status(500).json({ error: 'Failed to load private gallery.' });
  }
});

app.get('/api/companion/gallery/stats', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const stats = await getCompanionGalleryStats(req.dbUser!.id, profile.id);
    res.json({ ok: true, ...stats });
  } catch {
    res.status(500).json({ ok: false, error: 'Failed to load gallery stats.' });
  }
});

app.post('/api/companion/gallery/recover', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const result = await recoverCompanionGalleryStorage(req.dbUser!.id, profile.id);
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Recovery scan failed.' });
  }
});

app.put(
  '/api/companion/gallery/:id/reupload',
  requireAuth,
  galleryUpload.single('file'),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid gallery item ID.' });
        return;
      }
      const file = req.file;
      if (!file || !file.buffer || file.buffer.length === 0) {
        res.status(400).json({ error: 'Please select a replacement media file.' });
        return;
      }
      const detectedMime = detectMediaMimeFromBytes(file.buffer, file.mimetype || '');
      const allowed = [
        'image/png',
        'image/jpeg',
        'image/webp',
        'image/gif',
        'video/mp4',
        'video/webm',
        'video/quicktime',
        'audio/wav',
        'audio/x-wav',
        'audio/mpeg',
        'audio/mp3',
        'audio/ogg',
        'audio/webm',
        'audio/mp4',
        'audio/flac',
      ];
      if (!allowed.includes(detectedMime)) {
        res.status(400).json({
          error: 'Unsupported media format. Upload PNG, JPEG, WebP, GIF, MP4, WebM, MOV, WAV, MP3, OGG, or M4A.',
        });
        return;
      }
      const updated = await reuploadCompanionGalleryItem(req.dbUser!.id, id, detectedMime, file.buffer);
      if (!updated) {
        res.status(404).json({ error: 'Gallery item not found.' });
        return;
      }
      res.json({ ok: true, item: updated });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Re-upload failed.' });
    }
  }
);

app.post('/api/companion/gallery/upload', requireAuth, galleryUpload.single('file'), async (req: AuthRequest, res: Response) => {
  try {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Please select a file to upload.' });
      return;
    }
    const allowedImages = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
    const allowedVideos = ['video/mp4', 'video/webm', 'video/quicktime'];
    const allowedAudio = ['audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/mp3', 'audio/ogg', 'audio/webm'];
    const isImage = allowedImages.includes(file.mimetype);
    const isVideo = allowedVideos.includes(file.mimetype);
    const isAudio = allowedAudio.includes(file.mimetype);
    if (!isImage && !isAudio && !isVideo) {
      res.status(400).json({ error: 'Only PNG/JPEG/WebP/GIF images, MP4/WebM/MOV videos, or WAV/MP3/OGG/WebM audio files are permitted.' });
      return;
    }
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const rawCat = String(req.body?.category || (isAudio ? 'voice_messages' : 'shared_images'));
    const category = (VALID_GALLERY_CATEGORIES.has(rawCat) ? rawCat : isAudio ? 'voice_messages' : 'shared_images') as CompanionGalleryCategory;
    const title = String(req.body?.title || file.originalname.replace(/\.[^.]+$/, '') || 'Uploaded media').slice(0, 100);
    const isReference = req.body?.isReference === 'true';
    const referenceRole = typeof req.body?.referenceRole === 'string' && req.body.referenceRole.trim() ? req.body.referenceRole.trim().slice(0, 40) : null;
    const familyMemberId = req.body?.familyMemberId ? Number(req.body.familyMemberId) : null;

    if (category === 'mature_romantic' && (!profile.matureModeEnabled || !profile.ageVerified)) {
      res.status(403).json({ error: 'Enable Mature Romantic Mode (18+) with age verification in Settings first.' });
      return;
    }

    const rawTags = req.body?.tags;
    const tagList = Array.isArray(rawTags)
      ? rawTags.map(String)
      : typeof rawTags === 'string'
        ? rawTags.split(',').map((t) => t.trim()).filter(Boolean)
        : [];
    const promptHint = [
      file.originalname || '',
      tagList.length > 0 ? `[tags: ${tagList.slice(0, 18).join(', ')}]` : '',
    ]
      .filter(Boolean)
      .join(' ');

    const item = await saveCompanionGalleryBytes({
      userId: req.dbUser!.id,
      companionId: profile.id,
      category,
      mediaType: isAudio ? 'audio' : isVideo ? 'video' : 'image',
      title,
      caption: String(req.body?.caption || '').slice(0, 300),
      prompt: promptHint || null,
      source: isReference ? 'reference' : 'uploaded',
      provider: 'user_upload',
      mimeType: file.mimetype,
      bytes: file.buffer,
      isFictional: true,
      isReference,
      referenceRole,
    });

    if (familyMemberId && Number.isInteger(familyMemberId) && isImage) {
      await db
        .update(companionFamilyProfiles)
        .set({ referenceMediaId: item.id, updatedAt: new Date() })
        .where(and(eq(companionFamilyProfiles.id, familyMemberId), eq(companionFamilyProfiles.userId, req.dbUser!.id)));
    }

    res.status(201).json({ item });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Upload failed.' });
  }
});

// Secure ZIP Media Library import (strict zip-slip, size, extension, and magic-byte validation)
const zipGalleryUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 60 * 1024 * 1024 },
});

app.post(
  '/api/companion/gallery/import-zip',
  requireAuth,
  zipGalleryUpload.single('file'),
  async (req: AuthRequest, res: Response) => {
    try {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Please select a ZIP media archive to import.' });
        return;
      }
      const lowerName = (file.originalname || '').toLowerCase();
      const isZip =
        lowerName.endsWith('.zip') ||
        file.mimetype === 'application/zip' ||
        file.mimetype === 'application/x-zip-compressed' ||
        file.mimetype === 'application/octet-stream';
      if (!isZip || file.buffer.length < 4 || file.buffer[0] !== 0x50 || file.buffer[1] !== 0x4b) {
        res.status(400).json({ error: 'Uploaded file is not a valid ZIP archive.' });
        return;
      }
      const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
      const result = await importCompanionMediaZip({
        userId: req.dbUser!.id,
        companionId: profile.id,
        zipBuffer: file.buffer,
        archiveName: file.originalname || 'media.zip',
      });
      res.status(result.ok ? 201 : 400).json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'ZIP import failed.' });
    }
  }
);

app.get('/api/companion/gallery/import-zip/config', requireAuth, (_req: AuthRequest, res: Response) => {
  res.json({ ok: true, ...getZipImportConfig() });
});

app.post('/api/companion/gallery/import-zip/init', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const body = z
      .object({
        archiveName: z.string().min(1).max(200),
        totalBytes: z.number().int().positive(),
        totalChunks: z.number().int().positive(),
      })
      .parse(req.body);
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const session = await initChunkedZipUpload({
      userId: req.dbUser!.id,
      companionId: profile.id,
      archiveName: body.archiveName,
      totalBytes: body.totalBytes,
      totalChunks: body.totalChunks,
    });
    res.status(201).json({ ok: true, ...session });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Could not start chunked ZIP upload.' });
  }
});

const zipChunkUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024 },
});

app.put(
  '/api/companion/gallery/import-zip/chunk/:uploadId/:chunkIndex',
  requireAuth,
  zipChunkUpload.single('chunk'),
  async (req: AuthRequest, res: Response) => {
    try {
      const uploadId = String(req.params.uploadId);
      const chunkIndex = Number(req.params.chunkIndex);
      if (!req.file?.buffer?.length) {
        res.status(400).json({ ok: false, error: 'Missing chunk payload.' });
        return;
      }
      const progress = await writeZipUploadChunk({
        uploadId,
        userId: req.dbUser!.id,
        chunkIndex,
        bytes: req.file.buffer,
      });
      res.json({ ok: true, ...progress });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Chunk upload failed.';
      res.status(msg === 'FORBIDDEN' ? 403 : 400).json({ ok: false, error: msg === 'FORBIDDEN' ? 'Access denied.' : msg });
    }
  }
);

app.post(
  '/api/companion/gallery/import-zip/finalize/:uploadId',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const uploadId = String(req.params.uploadId);
      const result = await finalizeChunkedZipUpload({
        uploadId,
        userId: req.dbUser!.id,
      });
      res.status(result.ok ? 201 : 400).json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ZIP finalize failed.';
      res.status(msg === 'FORBIDDEN' ? 403 : 400).json({ ok: false, error: msg === 'FORBIDDEN' ? 'Access denied.' : msg });
    }
  }
);

app.get('/api/companion/gallery/match', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const query = String(req.query.q || '');
    const preferredRaw = String(req.query.type || 'any');
    const preferredMediaType =
      preferredRaw === 'video' || preferredRaw === 'gif' || preferredRaw === 'image' || preferredRaw === 'animated_first'
        ? preferredRaw
        : 'any';
    const preferredTags = String(req.query.tags || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const excludeIds = String(req.query.exclude || '')
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n > 0);
    const [profile, userPrefsRow] = await Promise.all([
      getOrCreateCompanionProfile(req.dbUser!.id),
      getOrCreateUserPreferences(req.dbUser!.id),
    ]);
    const rows = await getCompanionPreferences(profile.id, req.dbUser!.id);
    const prefsMap: Record<string, string> = {};
    for (const r of rows) prefsMap[r.preferenceKey] = r.preferenceValue;
    const life = parseDreamLifeState(prefsMap);
    const policy = resolveEffectiveMaturePolicy({ userPrefs: userPrefsRow, companionProfile: profile });

    const galleryOnly = prefsMap.galleryOnly !== 'false';
    const match = await pickContextualLibraryMedia({
      userId: req.dbUser!.id,
      companionId: profile.id,
      query,
      preferredMediaType,
      preferredTags: preferredTags.length > 0 ? preferredTags : undefined,
      allowMature: policy.allowNonExplicitGlamourImages,
      childrenPresent: life.childrenPresent,
      uploadedOnly: galleryOnly,
      excludeIds,
    });
    res.json({
      ok: true,
      item: match
        ? {
            id: match.id,
            title: match.title,
            category: match.category,
            mediaType: match.mediaType,
            mimeType: match.mimeType,
            fileUrl: `/api/companion/gallery/${match.id}/file`,
          }
        : null,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Media lookup failed.' });
  }
});

app.post('/api/companion/gallery/generate', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      category: z.enum(['her_photos', 'romantic', 'glamour', 'mature_romantic', 'family_photos', 'nature']),
      title: z.string().min(2).max(100),
      prompt: z.string().min(3).max(800),
      targetRelation: z.string().max(40).nullable().optional(),
      aspectRatio: z.enum(['1:1', '3:4', '4:3', '16:9']).optional(),
    });
    const body = schema.parse(req.body ?? {});
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const result = await generateAndSaveCompanionImage({
      userId: req.dbUser!.id,
      profile,
      category: body.category,
      title: body.title,
      scenePrompt: body.prompt,
      targetRelation: body.targetRelation ?? 'companion',
      aspectRatio: body.aspectRatio,
    });
    if (!result.ok) {
      res.status(result.reason === 'mature_mode_locked' ? 403 : 503).json({
        ok: false,
        reason: result.reason,
        error: result.reason === 'mature_mode_locked' ? result.error : USER_SAFE_IMAGE_UNAVAILABLE,
      });
      return;
    }
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid generation request.' });
  }
});

app.post('/api/companion/gallery/:id/edit', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid gallery item ID.' });
      return;
    }
    const body = z
      .object({
        prompt: z.string().min(2).max(800).optional(),
        instruction: z.string().min(2).max(800).optional(),
      })
      .parse(req.body ?? {});
    const prompt = (body.prompt || body.instruction || '').trim();
    if (!prompt) {
      res.status(400).json({ error: 'Please describe the edit you want.' });
      return;
    }
    const [existing] = await db
      .select()
      .from(companionGallery)
      .where(and(eq(companionGallery.id, id), eq(companionGallery.userId, req.dbUser!.id)))
      .limit(1);
    if (!existing || existing.mediaType !== 'image' || !existing.storageKey) {
      res.status(404).json({ error: 'Source photo not found.' });
      return;
    }
    const [profile, userPrefsRow] = await Promise.all([
      getOrCreateCompanionProfile(req.dbUser!.id),
      getOrCreateUserPreferences(req.dbUser!.id),
    ]);
    const maturePolicy = resolveEffectiveMaturePolicy({
      userPrefs: userPrefsRow,
      companionProfile: profile,
    });
    const imgRoute = classifyContentRoute(prompt, maturePolicy, true);
    if (!imgRoute.allowed) {
      res.status(imgRoute.category === 'blocked_safety' ? 400 : 403).json({
        ok: false,
        error: imgRoute.reason || 'This photo edit request is not permitted.',
      });
      return;
    }
    const absPath = resolveSafeGalleryPath(req.dbUser!.id, existing.storageKey);
    const bytes = await fs.readFile(absPath);
    const fullPrompt = `${profile.companionName} fictional adult character. Appearance: ${profile.appearanceDescription}. Requested edit: ${prompt}. Keep face, eyes, and hairstyle consistent.`;
    const edited = await editRasterImage({
      prompt: fullPrompt,
      imageBase64: bytes.toString('base64'),
      mimeType: existing.mimeType || 'image/png',
    });
    if (!edited.ok || !edited.dataBase64) {
      const code = edited.reason === 'not_configured' || edited.reason === 'requires_paid_key' ? 503 : 502;
      res.status(code).json({ ok: false, reason: edited.reason, error: USER_SAFE_IMAGE_UNAVAILABLE });
      return;
    }
    const item = await saveCompanionGalleryBytes({
      userId: req.dbUser!.id,
      companionId: existing.companionId,
      conversationId: existing.conversationId,
      category: existing.category as CompanionGalleryCategory,
      mediaType: 'image',
      title: `${existing.title} (Edited)`.slice(0, 120),
      caption: prompt.slice(0, 200),
      prompt: fullPrompt,
      source: 'generated',
      provider: `${edited.provider} (${edited.model})`,
      mimeType: edited.mimeType || 'image/png',
      bytes: Buffer.from(edited.dataBase64, 'base64'),
      isFictional: true,
      referenceRole: existing.referenceRole || 'companion',
    });
    res.status(201).json({ ok: true, item });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid photo edit request.' });
  }
});

app.post('/api/companion/gallery/nature', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { query, limit } = z.object({ query: z.string().min(2).max(120), limit: z.number().int().min(1).max(4).optional() }).parse(req.body ?? {});
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const result = await searchAndSaveNaturePhotos({
      userId: req.dbUser!.id,
      companionId: profile.id,
      query,
      limit,
    });
    if (!result.ok) {
      res.status(502).json(result);
      return;
    }
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid nature search query.' });
  }
});

function mimeToAudioFormat(mimeType: string): string {
  const m = mimeType.toLowerCase();
  if (m.includes('mp3') || m.includes('mpeg')) return 'mp3';
  if (m.includes('ogg')) return 'ogg';
  if (m.includes('webm')) return 'webm';
  if (m.includes('aac')) return 'aac';
  if (m.includes('mp4') || m.includes('m4a')) return 'm4a';
  if (m.includes('flac')) return 'flac';
  return 'wav';
}

async function handleCompanionVoiceCreate(req: AuthRequest, res: Response) {
  try {
    const schema = z.object({
      text: z.string().min(1).max(1600),
      language: z.enum(['en-US', 'ta-IN']).optional(),
      conversationId: z.number().int().nullable().optional(),
      voiceId: z.enum(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']).optional(),
      tone: z.enum(['cute_sweet', 'warm_romantic', 'playful_smiling', 'soft_gentle']).optional(),
      speed: z.number().min(0.75).max(1.5).optional(),
      pitch: z.number().min(0.85).max(1.25).optional(),
      expressiveness: z.number().min(0).max(100).optional(),
    });
    const body = schema.parse(req.body ?? {});
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const prefRows = await getCompanionPreferences(profile.id, req.dbUser!.id);
    const prefsMap: Record<string, string> = {};
    for (const r of prefRows) prefsMap[r.preferenceKey] = r.preferenceValue;
    const voicePrefs = parseVoiceSettings(prefsMap);

    const resolvedLang: 'en-US' | 'ta-IN' =
      body.language ||
      (voicePrefs.voiceLanguage === 'ta-IN'
        ? 'ta-IN'
        : voicePrefs.voiceLanguage === 'en-US'
          ? 'en-US'
          : profile.preferredLanguage === 'ta' || /[\u0B80-\u0BFF]/.test(body.text)
            ? 'ta-IN'
            : 'en-US');

    const result = await generateAndSaveCompanionVoiceMessage({
      userId: req.dbUser!.id,
      companionId: profile.id,
      conversationId: body.conversationId ?? null,
      text: body.text,
      voiceId: body.voiceId || (profile.voiceId as 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr') || 'Kore',
      language: resolvedLang,
      companionName: profile.companionName,
      gender: profile.gender,
      tone: body.tone ?? voicePrefs.voiceTone,
      speed: body.speed ?? voicePrefs.voiceSpeed,
      pitch: body.pitch ?? voicePrefs.voicePitch,
      expressiveness: body.expressiveness ?? voicePrefs.voiceExpressiveness,
    });
    if (!result.ok || !result.item) {
      res.status(502).json(result);
      return;
    }
    const item = result.item;
    res.status(201).json({
      ok: true,
      mediaId: item.id,
      audioUrl: `/api/companion/media/${item.id}`,
      legacyUrl: item.fileUrl,
      durationSec: item.durationSec,
      format: mimeToAudioFormat(item.mimeType),
      mimeType: item.mimeType,
      transcript: item.prompt || item.caption,
      provider: item.provider,
      item,
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Invalid voice message request.' });
  }
}

app.post('/api/companion/voice', requireAuth, handleCompanionVoiceCreate);
app.post('/api/companion/gallery/voice', requireAuth, handleCompanionVoiceCreate);

// Authorized Song Search (iTunes India Search API + official YouTube/Spotify links)
app.get('/api/companion/music/search', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
    const mood = typeof req.query.mood === 'string' ? req.query.mood.trim().slice(0, 40) : 'romantic';
    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.round(rawLimit), 1), 12) : 6;
    const result = await searchAuthorizedSongs({ query: query || null, mood, limit });
    if (!result.ok) {
      res.status(502).json(result);
      return;
    }
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Song search failed.' });
  }
});

app.post('/api/companion/music/share', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      conversationId: z.number().int().nullable().optional(),
      song: z.object({
        id: z.string().min(1).max(120),
        title: z.string().min(1).max(160),
        artist: z.string().min(1).max(160),
        album: z.string().max(160).default('Single'),
        musicDirector: z.string().max(120).nullable().optional(),
        artworkUrl: z.string().max(500).nullable().optional(),
        previewUrl: z.string().max(500).nullable().optional(),
        appleMusicUrl: z.string().max(500).nullable().optional(),
        youtubeUrl: z.string().max(500),
        spotifyUrl: z.string().max(500),
        durationSec: z.number().nullable().optional(),
        releaseYear: z.string().max(10).nullable().optional(),
        mood: z.string().max(40).nullable().optional(),
        attribution: z.string().max(240).nullable().optional(),
      }),
    });
    const body = schema.parse(req.body ?? {});
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const saved = await saveSharedSongToGallery({
      userId: req.dbUser!.id,
      companionId: profile.id,
      conversationId: body.conversationId ?? null,
      song: {
        id: body.song.id,
        title: body.song.title,
        artist: body.song.artist,
        album: body.song.album,
        musicDirector: body.song.musicDirector ?? null,
        artworkUrl: body.song.artworkUrl && /^https:\/\//i.test(body.song.artworkUrl) ? body.song.artworkUrl : null,
        previewUrl: body.song.previewUrl && /^https:\/\//i.test(body.song.previewUrl) ? body.song.previewUrl : null,
        appleMusicUrl: body.song.appleMusicUrl && /^https:\/\//i.test(body.song.appleMusicUrl) ? body.song.appleMusicUrl : null,
        youtubeUrl: /^https:\/\//i.test(body.song.youtubeUrl)
          ? body.song.youtubeUrl
          : `https://www.youtube.com/results?search_query=${encodeURIComponent(`${body.song.title} ${body.song.artist}`)}`,
        spotifyUrl: /^https:\/\//i.test(body.song.spotifyUrl)
          ? body.song.spotifyUrl
          : `https://open.spotify.com/search/${encodeURIComponent(`${body.song.title} ${body.song.artist}`)}`,
        durationSec: body.song.durationSec ?? 30,
        releaseYear: body.song.releaseYear ?? null,
        mood: body.song.mood ?? 'romantic',
        attribution: body.song.attribution ?? 'Official metadata & 30s preview via Apple iTunes Catalog',
      },
    });
    res.status(201).json({ item: saved });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid shared song payload.' });
  }
});

app.post('/api/companion/music', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      mode: z.enum(['original', 'search']).default('original'),
      title: z.string().max(120).optional(),
      lyrics: z.string().max(2500).optional(),
      prompt: z.string().max(500).optional(),
      query: z.string().max(120).optional(),
      mood: z.string().max(40).default('romantic'),
      language: z.enum(['Tamil', 'English', 'Tanglish']).optional(),
      vocalGender: z.enum(['female', 'male']).optional(),
      durationSec: z.number().int().min(10).max(180).optional(),
      conversationId: z.number().int().nullable().optional(),
    });
    const body = schema.parse(req.body ?? {});
    if (body.mode === 'search') {
      const searchRes = await searchAuthorizedSongs({
        query: body.query || body.prompt || null,
        mood: body.mood,
        limit: 6,
      });
      if (!searchRes.ok) {
        res.status(502).json(searchRes);
        return;
      }
      res.json(searchRes);
      return;
    }

    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const vocalGender =
      body.vocalGender ||
      (profile.gender.toLowerCase().includes('male') && !profile.gender.toLowerCase().includes('female')
        ? 'male'
        : 'female');
    const songLang =
      body.language || (profile.preferredLanguage === 'ta' ? 'Tamil' : profile.preferredLanguage === 'en' ? 'English' : 'Tanglish');
    let lyrics = (body.lyrics || '').trim();
    if (!lyrics) {
      const topic = (body.prompt || `${body.mood} song`).trim();
      const lyricPrompt =
        songLang === 'Tamil'
          ? `"${topic}" என்ற வேண்டுகோளுக்கு ஏற்ப பல்லவி மற்றும் 2 சரணங்களுடன் அசல் தமிழ் பாடல் வரிகள் எழுது.`
          : songLang === 'Tanglish'
            ? `Write a sweet original 12-16 line Tamil/Tanglish ${body.mood} song lyric about: "${topic}". Include Pallavi and Charanam.`
            : `Write a sweet original 12-16 line ${body.mood} English song lyric about: "${topic}". Include Verse and Chorus.`;
      const gen = await ai.interactions.create({
        model: 'gemini-3.5-flash',
        input: lyricPrompt,
        system_instruction: `You are ${profile.companionName}, a warm musical AI companion. Output only the original song lyrics with a short title.`,
        generation_config: { thinking_level: 'minimal' },
        store: false,
      });
      lyrics = (gen.output_text || '').trim();
    }

    const title = (body.title || `${profile.companionName}'s ${body.mood.replace('_', ' ')} song`).trim().slice(0, 100);
    const result = await generateAndSaveCompanionSong({
      userId: req.dbUser!.id,
      companionId: profile.id,
      conversationId: body.conversationId ?? null,
      title,
      lyrics,
      prompt: body.prompt || `soft ${body.mood} melody, warm sweet ${vocalGender} vocal, ${songLang.toLowerCase()} acoustic ballad`,
      mood: body.mood,
      language: songLang,
      vocalGender,
      durationSec: body.durationSec ?? 30,
      companionName: profile.companionName,
    });
    if (!result.ok || !result.item) {
      const fallbackSongs = await searchAuthorizedSongs({ mood: body.mood, limit: 3 });
      res.status(503).json({
        ok: false,
        reason: result.reason || 'provider_not_configured',
        error: result.error,
        lyrics,
        suggestedSongs: fallbackSongs.ok ? fallbackSongs.songs : [],
      });
      return;
    }
    const item = result.item;
    res.status(201).json({
      ok: true,
      mediaId: item.id,
      audioUrl: `/api/companion/media/${item.id}`,
      legacyUrl: item.fileUrl,
      durationSec: item.durationSec,
      format: mimeToAudioFormat(item.mimeType),
      mimeType: item.mimeType,
      lyrics,
      provider: item.provider,
      item,
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Invalid music request.' });
  }
});

app.post('/api/companion/music/sing', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      title: z.string().min(2).max(100),
      lyrics: z.string().min(4).max(2000),
      prompt: z.string().max(400).optional(),
      mood: z.string().max(40).optional(),
      language: z.string().max(30).optional(),
      vocalGender: z.enum(['female', 'male']).optional(),
      durationSec: z.number().int().min(10).max(180).optional(),
      conversationId: z.number().int().nullable().optional(),
    });
    const body = schema.parse(req.body ?? {});
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const result = await generateAndSaveCompanionSong({
      userId: req.dbUser!.id,
      companionId: profile.id,
      conversationId: body.conversationId ?? null,
      title: body.title,
      lyrics: body.lyrics,
      prompt: body.prompt || `soft romantic ${body.mood || 'love'} melody, warm sweet female vocal`,
      mood: body.mood || 'romantic',
      language: body.language,
      vocalGender: body.vocalGender,
      durationSec: body.durationSec,
      companionName: profile.companionName,
    });
    if (!result.ok) {
      res.status(503).json(result);
      return;
    }
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid singing request.' });
  }
});

app.post('/api/companion/gallery/:id/played', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid gallery item ID.' });
      return;
    }
    const updated = await markGalleryItemPlayed(req.dbUser!.id, id);
    if (!updated) {
      res.status(404).json({ error: 'Gallery item not found.' });
      return;
    }
    res.json({ item: updated });
  } catch {
    res.status(500).json({ error: 'Failed to record playback.' });
  }
});

app.get('/api/companion/gallery/health', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const health = await getGalleryStorageHealth(req.dbUser!.id, profile.id);
    res.json({ ok: true, ...health });
  } catch {
    res.status(500).json({ ok: false, error: 'Failed to check gallery storage health.' });
  }
});

async function serveCompanionMediaFile(req: AuthRequest, res: Response) {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid media ID.' });
      return;
    }
    const file = await readCompanionGalleryFile(req.dbUser!.id, id);
    if (!file || !file.bytes || file.bytes.length === 0) {
      res.status(404).json({ error: 'Media file not found in persistent storage.' });
      return;
    }
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Accept-Ranges', 'bytes');

    const total = file.bytes.length;
    if (req.method === 'HEAD') {
      res.setHeader('Content-Length', String(total));
      res.status(200).end();
      return;
    }

    const range = req.headers.range;
    if (range && (file.mimeType.startsWith('audio/') || file.mimeType.startsWith('video/'))) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (m) {
        const startByte = m[1] ? Number(m[1]) : 0;
        const endByte = m[2] ? Math.min(Number(m[2]), total - 1) : total - 1;
        if (Number.isInteger(startByte) && Number.isInteger(endByte) && startByte <= endByte && startByte < total) {
          res.status(206);
          res.setHeader('Content-Range', `bytes ${startByte}-${endByte}/${total}`);
          res.setHeader('Content-Length', String(endByte - startByte + 1));
          res.send(file.bytes.subarray(startByte, endByte + 1));
          return;
        }
        res.status(416);
        res.setHeader('Content-Range', `bytes */${total}`);
        res.end();
        return;
      }
    }
    res.setHeader('Content-Length', String(total));
    res.send(file.bytes);
  } catch {
    res.status(500).json({ error: 'Failed to serve media file.' });
  }
}

app.get('/api/companion/media/:id', requireAuth, serveCompanionMediaFile);
app.head('/api/companion/media/:id', requireAuth, serveCompanionMediaFile);
app.get('/api/companion/gallery/:id/file', requireAuth, serveCompanionMediaFile);
app.head('/api/companion/gallery/:id/file', requireAuth, serveCompanionMediaFile);

app.put('/api/companion/gallery/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const body = z
      .object({
        isFavorite: z.boolean().optional(),
        title: z.string().min(1).max(120).optional(),
        category: z
          .enum(['her_photos', 'romantic', 'glamour', 'mature_romantic', 'family_photos', 'nature', 'shared_images', 'voice_messages', 'songs'])
          .optional(),
        isReference: z.boolean().optional(),
        referenceRole: z.string().max(40).nullable().optional(),
      })
      .parse(req.body ?? {});
    const updated = await updateCompanionGalleryItem(req.dbUser!.id, id, body);
    if (!updated) {
      res.status(404).json({ error: 'Gallery item not found.' });
      return;
    }
    res.json({ item: updated });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid gallery update.' });
  }
});

app.delete('/api/companion/gallery/generated/all', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const count = await deleteAllGeneratedGalleryItems(req.dbUser!.id, profile.id);
    res.json({ deletedCount: count });
  } catch {
    res.status(500).json({ error: 'Failed to clear generated gallery items.' });
  }
});

app.delete('/api/companion/gallery/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const deleted = await deleteCompanionGalleryItem(req.dbUser!.id, id);
    if (!deleted) {
      res.status(404).json({ error: 'Gallery item not found.' });
      return;
    }
    res.json({ deleted: true });
  } catch {
    res.status(500).json({ error: 'Failed to delete gallery item.' });
  }
});

// ---------------- ADMIN DASHBOARD ----------------
app.get('/api/admin/overview', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const [
      [userCountRow],
      [activeUserRow],
      [convCountRow],
      [msgCountRow],
      [docCountRow],
      [memCountRow],
      [usageTotalsRow],
      [failedRow],
      recentUsers,
      recentAudit,
      recentErrors,
      settings,
    ] = await Promise.all([
      db.select({ total: count() }).from(users),
      db.select({ total: count() }).from(users).where(eq(users.isActive, true)),
      db.select({ total: count() }).from(conversations),
      db.select({ total: count() }).from(messages),
      db.select({ total: count() }).from(documents),
      db.select({ total: count() }).from(userMemories),
      db
        .select({
          total: count(),
          avgMs: sql<number>`coalesce(round(avg(${usageLogs.durationMs})), 0)`,
        })
        .from(usageLogs),
      db.select({ total: count() }).from(usageLogs).where(eq(usageLogs.status, 'error')),
      db
        .select({
          id: users.id,
          email: users.email,
          displayName: users.displayName,
          role: users.role,
          isActive: users.isActive,
          createdAt: users.createdAt,
        })
        .from(users)
        .orderBy(desc(users.createdAt))
        .limit(50),
      db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(30),
      db
        .select()
        .from(usageLogs)
        .where(or(eq(usageLogs.status, 'error'), eq(usageLogs.status, 'interrupted')))
        .orderBy(desc(usageLogs.createdAt))
        .limit(20),
      getOrCreateAppSettings(),
    ]);

    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = totalMem - freeMem;
    const cpus = os.cpus();

    res.json({
      stats: {
        totalUsers: Number(userCountRow?.total ?? 0),
        activeUsers: Number(activeUserRow?.total ?? 0),
        totalConversations: Number(convCountRow?.total ?? 0),
        totalMessages: Number(msgCountRow?.total ?? 0),
        totalDocuments: Number(docCountRow?.total ?? 0),
        totalMemories: Number(memCountRow?.total ?? 0),
        totalRequests: Number(usageTotalsRow?.total ?? 0),
        failedRequests: Number(failedRow?.total ?? 0),
        avgResponseMs: Number(usageTotalsRow?.avgMs ?? 0),
      },
      system: {
        platform: os.platform(),
        arch: os.arch(),
        nodeVersion: process.version,
        cpuCores: cpus.length,
        cpuModel: cpus[0]?.model ?? 'Unknown CPU',
        loadAvg1m: Number(os.loadavg()[0]?.toFixed(2) ?? 0),
        memoryUsedMb: Math.round(usedMem / (1024 * 1024)),
        memoryTotalMb: Math.round(totalMem / (1024 * 1024)),
        memoryUsedPct: totalMem > 0 ? Math.round((usedMem / totalMem) * 100) : 0,
        uptimeSeconds: Math.round(process.uptime()),
        activeStreamCount: activeStreams.size,
        databaseStatus: 'connected',
        aiEngineStatus: process.env.GEMINI_API_KEY ? 'configured' : 'missing_key',
        searchServiceStatus: settings.webSearchEnabled ? 'enabled' : 'disabled',
      },
      models: await getMergedModelProfiles(),
      settings,
      users: recentUsers,
      auditLogs: recentAudit,
      errorLogs: recentErrors,
    });
  } catch (error) {
    console.error('Admin overview failed:', error);
    res.status(500).json({ error: 'Failed to load admin overview.' });
  }
});

// ---------------- ARTIFACTS (DOWNLOAD, PREVIEW, VERSIONING, REVISION, CONVERSION) ----------------
const ARTIFACT_FORMAT_ENUM = z.enum(['pdf', 'docx', 'xlsx', 'pptx', 'csv', 'txt', 'md', 'json', 'html', 'zip']);

app.get('/api/artifacts', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const convParam = Number(req.query.conversationId);
    const whereClause =
      Number.isInteger(convParam) && convParam > 0
        ? and(eq(generatedArtifacts.userId, req.dbUser!.id), eq(generatedArtifacts.conversationId, convParam))
        : eq(generatedArtifacts.userId, req.dbUser!.id);

    const rows = await db
      .select()
      .from(generatedArtifacts)
      .where(whereClause)
      .orderBy(desc(generatedArtifacts.createdAt))
      .limit(50);

    res.json({
      artifacts: rows.map((r) => artifactRowToDTO(r)),
    });
  } catch {
    res.status(500).json({ error: 'Failed to load artifacts.' });
  }
});

app.get('/api/artifacts/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid artifact ID.' });
      return;
    }
    const [row] = await db
      .select()
      .from(generatedArtifacts)
      .where(and(eq(generatedArtifacts.id, id), eq(generatedArtifacts.userId, req.dbUser!.id)))
      .limit(1);
    if (!row) {
      res.status(404).json({ error: 'Artifact not found.' });
      return;
    }
    res.json({ artifact: artifactRowToDTO(row) });
  } catch {
    res.status(500).json({ error: 'Failed to load artifact.' });
  }
});

app.get('/api/artifacts/:id/versions', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid artifact ID.' });
      return;
    }
    const versions = await getArtifactVersionHistory(req.dbUser!.id, id);
    res.json({ versions });
  } catch {
    res.status(500).json({ error: 'Failed to load artifact version history.' });
  }
});

app.post('/api/artifacts/:id/convert', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid artifact ID.' });
      return;
    }
    const { targetFormat } = z.object({ targetFormat: ARTIFACT_FORMAT_ENUM }).parse(req.body ?? {});
    const { artifact, summary } = await convertExistingArtifact({
      userId: req.dbUser!.id,
      artifactId: id,
      targetFormat: targetFormat as ArtifactKind,
    });
    res.status(201).json({ ok: true, artifact, summary });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Conversion failed.' });
  }
});

app.post('/api/artifacts/:id/revise', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid artifact ID.' });
      return;
    }
    const { instruction, targetFormat } = z
      .object({
        instruction: z.string().min(2).max(1500),
        targetFormat: ARTIFACT_FORMAT_ENUM.optional(),
      })
      .parse(req.body ?? {});
    const { artifact, summary } = await reviseExistingArtifact({
      userId: req.dbUser!.id,
      artifactId: id,
      instruction,
      targetFormat: targetFormat as ArtifactKind | undefined,
    });
    res.status(201).json({ ok: true, artifact, summary });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Revision failed.' });
  }
});

app.post('/api/artifacts/:id/regenerate', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid artifact ID.' });
      return;
    }
    const { artifact, summary } = await reviseExistingArtifact({
      userId: req.dbUser!.id,
      artifactId: id,
      instruction: 'Regenerate a cleaner, more polished, and well-organized version preserving all facts and language.',
    });
    res.status(201).json({ ok: true, artifact, summary });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Regeneration failed.' });
  }
});

app.delete('/api/artifacts/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid artifact ID.' });
      return;
    }
    const [deleted] = await db
      .delete(generatedArtifacts)
      .where(and(eq(generatedArtifacts.id, id), eq(generatedArtifacts.userId, req.dbUser!.id)))
      .returning({ storageKey: generatedArtifacts.storageKey });
    if (!deleted) {
      res.status(404).json({ error: 'Artifact not found.' });
      return;
    }
    try {
      await fs.unlink(getArtifactAbsolutePath(deleted.storageKey));
    } catch {
      // ignore missing file on disk
    }
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Failed to delete artifact.' });
  }
});

app.get('/api/artifacts/:id/download', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid artifact ID.' });
      return;
    }
    const [row] = await db
      .select()
      .from(generatedArtifacts)
      .where(and(eq(generatedArtifacts.id, id), eq(generatedArtifacts.userId, req.dbUser!.id)))
      .limit(1);
    if (!row) {
      res.status(404).json({ error: 'Artifact not found.' });
      return;
    }
    const absPath = getArtifactAbsolutePath(row.storageKey);
    const bytes = await fs.readFile(absPath);
    res.setHeader('Content-Type', row.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${row.filename.replace(/"/g, '')}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(bytes);
  } catch {
    res.status(404).json({ error: 'Artifact file unavailable.' });
  }
});

app.get('/api/artifacts/:id/preview', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid artifact ID.' });
      return;
    }
    const [row] = await db
      .select()
      .from(generatedArtifacts)
      .where(and(eq(generatedArtifacts.id, id), eq(generatedArtifacts.userId, req.dbUser!.id)))
      .limit(1);
    if (!row) {
      res.status(404).json({ error: 'Artifact not found.' });
      return;
    }
    const absPath = getArtifactAbsolutePath(row.storageKey);
    const bytes = await fs.readFile(absPath);
    res.setHeader('Content-Type', row.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${row.filename.replace(/"/g, '')}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (row.kind === 'html' || row.kind === 'svg') {
      res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; style-src 'unsafe-inline';");
    }
    res.send(bytes);
  } catch {
    res.status(404).json({ error: 'Artifact preview unavailable.' });
  }
});

// ---------------- IMAGES (UNIFIED INTELLIGENT STUDIO + VECTOR SVG) ----------------
app.post('/api/images/studio', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const {
      prompt,
      mode = 'auto',
      aspectRatio,
      count: requestedCount,
      imageBase64,
      mimeType,
      conversationId,
    } = z
      .object({
        prompt: z.string().min(2).max(2000),
        mode: z.enum(['auto', 'raster', 'vector']).optional(),
        aspectRatio: z.enum(['1:1', '16:9', '9:16', '4:3', '3:4']).optional(),
        count: z.number().int().min(1).max(2).optional(),
        imageBase64: z.string().min(10).max(10_000_000).optional(),
        mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']).optional(),
        conversationId: z.number().int().positive().nullable().optional(),
      })
      .parse(req.body ?? {});

    const hasRefImage = Boolean(imageBase64 && mimeType);
    const resolvedMode = hasRefImage ? 'raster' : detectStudioOutputMode(prompt, mode);

    if (resolvedMode === 'vector') {
      const kindLabel = detectVectorKindLabel(prompt);
      const { artifact, summary } = await createVectorSvgArtifactFromPrompt({
        userId: req.dbUser!.id,
        conversationId: conversationId ?? null,
        prompt,
        kindLabel,
      });
      res.status(201).json({
        ok: true,
        mode: 'vector',
        kindLabel,
        artifact,
        artifacts: [artifact],
        summary,
      });
      return;
    }

    const userPrefsRow = await getOrCreateUserPreferences(req.dbUser!.id);
    const maturePolicy = resolveEffectiveMaturePolicy({ userPrefs: userPrefsRow });
    const imgRoute = classifyContentRoute(prompt, maturePolicy, true);
    if (!imgRoute.allowed) {
      res.status(imgRoute.category === 'blocked_safety' ? 400 : 403).json({
        ok: false,
        mode: 'raster',
        error: imgRoute.reason || 'This image request is not permitted.',
      });
      return;
    }

    const plan = await planCreativeImageRequest({
      userId: req.dbUser!.id,
      conversationId: conversationId ?? null,
      userPrompt: prompt,
      hasImageAttachment: hasRefImage,
      isEditIntent: hasRefImage,
    });

    if (plan.action === 'blocked') {
      res.status(400).json({
        ok: false,
        mode: 'raster',
        error: plan.blockedMessage || 'Unable to generate this image request.',
      });
      return;
    }

    const effectiveRatio = aspectRatio || plan.aspectRatio;
    const totalToGenerate = hasRefImage ? 1 : Math.min(2, Math.max(1, requestedCount ?? plan.requestedCount ?? 1));
    const artifacts = [];

    for (let i = 0; i < totalToGenerate; i += 1) {
      const variationSuffix =
        totalToGenerate > 1
          ? i === 0
            ? ' Subtle primary composition.'
            : ' Fresh alternate angle and lighting variation keeping consistent subject.'
          : '';
      const result = hasRefImage
        ? await editRasterImage({
            prompt: plan.internalPrompt,
            imageBase64: imageBase64!,
            mimeType: mimeType!,
            aspectRatio: effectiveRatio,
          })
        : await generateRasterImage({
            prompt: `${plan.internalPrompt}${variationSuffix}`,
            aspectRatio: effectiveRatio,
            transparent: plan.editOperation === 'remove_background',
            skipCache: totalToGenerate > 1 || plan.action === 'variation',
          });

      if (!result.ok || !result.dataBase64) {
        if (artifacts.length === 0) {
          const statusCode =
            result.reason === 'quota_exhausted'
              ? 429
              : result.reason === 'requires_paid_key' || result.reason === 'not_configured'
                ? 503
                : 502;
          res.status(statusCode).json({
            ok: false,
            mode: 'raster',
            retryAfterSec: result.retryAfterSec ?? null,
            error: result.userMessage || USER_SAFE_IMAGE_UNAVAILABLE,
          });
          return;
        }
        break;
      }

      const artifact = await persistArtifact({
        userId: req.dbUser!.id,
        conversationId: conversationId ?? null,
        kind: 'image',
        filename: hasRefImage
          ? 'vektor_edited_image'
          : totalToGenerate > 1
            ? `vektor_image_${i + 1}`
            : 'vektor_generated_image',
        title: plan.shortTitle,
        mimeType: result.mimeType || 'image/png',
        bytes: Buffer.from(result.dataBase64, 'base64'),
        metadata: {
          aspectRatio: effectiveRatio,
          style: plan.style,
          editOperation: plan.editOperation || 'none',
          variation: i + 1,
          width: result.width ?? null,
          height: result.height ?? null,
          byteLength: result.byteLength ?? null,
          qualityScore: result.qualityScore ?? null,
          provider: result.provider,
          model: result.model,
          sourcePrompt: prompt.slice(0, 300),
          editedFromReference: hasRefImage,
        },
      });
      artifacts.push(artifact);
    }

    res.status(201).json({
      ok: true,
      mode: 'raster',
      artifact: artifacts[0],
      artifacts,
    });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid studio request.' });
  }
});

app.post('/api/images/generate', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { prompt, aspectRatio, count: requestedCount, conversationId } = z
      .object({
        prompt: z.string().min(2).max(2000),
        aspectRatio: z.enum(['1:1', '16:9', '9:16', '4:3', '3:4']).optional(),
        count: z.number().int().min(1).max(2).optional(),
        conversationId: z.number().int().positive().nullable().optional(),
      })
      .parse(req.body);

    const userPrefsRow = await getOrCreateUserPreferences(req.dbUser!.id);
    const maturePolicy = resolveEffectiveMaturePolicy({ userPrefs: userPrefsRow });
    const imgRoute = classifyContentRoute(prompt, maturePolicy, true);
    if (!imgRoute.allowed) {
      res.status(imgRoute.category === 'blocked_safety' ? 400 : 403).json({
        ok: false,
        error: imgRoute.reason || 'This image request is not permitted.',
      });
      return;
    }

    const plan = await planCreativeImageRequest({
      userId: req.dbUser!.id,
      conversationId: conversationId ?? null,
      userPrompt: prompt,
      hasImageAttachment: false,
      isEditIntent: false,
    });

    if (plan.action === 'blocked') {
      res.status(400).json({
        ok: false,
        error: plan.blockedMessage || 'Unable to generate this image request.',
      });
      return;
    }

    const effectiveRatio = aspectRatio || plan.aspectRatio;
    const totalToGenerate = Math.min(2, Math.max(1, requestedCount ?? plan.requestedCount ?? 1));
    const artifacts = [];

    for (let i = 0; i < totalToGenerate; i += 1) {
      const variationSuffix =
        totalToGenerate > 1
          ? i === 0
            ? ' Subtle primary composition.'
            : ' Fresh alternate angle and lighting variation keeping consistent subject.'
          : '';
      const result = await generateRasterImage({
        prompt: `${plan.internalPrompt}${variationSuffix}`,
        aspectRatio: effectiveRatio,
        transparent: plan.editOperation === 'remove_background',
        skipCache: totalToGenerate > 1 || plan.action === 'variation',
      });
      if (!result.ok || !result.dataBase64) {
        if (artifacts.length === 0) {
          const statusCode =
            result.reason === 'quota_exhausted'
              ? 429
              : result.reason === 'requires_paid_key' || result.reason === 'not_configured'
                ? 503
                : 502;
          res.status(statusCode).json({
            ok: false,
            retryAfterSec: result.retryAfterSec ?? null,
            error: result.userMessage || USER_SAFE_IMAGE_UNAVAILABLE,
          });
          return;
        }
        break;
      }
      const artifact = await persistArtifact({
        userId: req.dbUser!.id,
        conversationId: conversationId ?? null,
        kind: 'image',
        filename: totalToGenerate > 1 ? `vektor_image_${i + 1}` : 'vektor_generated_image',
        title: plan.shortTitle,
        mimeType: result.mimeType || 'image/png',
        bytes: Buffer.from(result.dataBase64, 'base64'),
        metadata: {
          aspectRatio: effectiveRatio,
          style: plan.style,
          editOperation: plan.editOperation || 'none',
          variation: i + 1,
          width: result.width ?? null,
          height: result.height ?? null,
          byteLength: result.byteLength ?? null,
          qualityScore: result.qualityScore ?? null,
          provider: result.provider,
          model: result.model,
          sourcePrompt: prompt.slice(0, 300),
        },
      });
      artifacts.push(artifact);
    }

    res.status(201).json({ ok: true, artifact: artifacts[0], artifacts });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid image request.' });
  }
});

app.post('/api/images/edit', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { prompt, imageBase64, mimeType } = z
      .object({
        prompt: z.string().min(2).max(2000),
        imageBase64: z.string().min(10).max(10_000_000),
        mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
      })
      .parse(req.body);
    const userPrefsRow = await getOrCreateUserPreferences(req.dbUser!.id);
    const maturePolicy = resolveEffectiveMaturePolicy({ userPrefs: userPrefsRow });
    const imgRoute = classifyContentRoute(prompt, maturePolicy, true);
    if (!imgRoute.allowed) {
      res.status(imgRoute.category === 'blocked_safety' ? 400 : 403).json({
        ok: false,
        error: imgRoute.reason || 'This image edit request is not permitted.',
      });
      return;
    }
    const result = await editRasterImage({ prompt, imageBase64, mimeType });
    if (!result.ok || !result.dataBase64) {
      const statusCode =
        result.reason === 'requires_paid_key' || result.reason === 'not_configured' ? 503 : 502;
      res.status(statusCode).json({
        ok: false,
        error: USER_SAFE_IMAGE_UNAVAILABLE,
      });
      return;
    }
    const artifact = await persistArtifact({
      userId: req.dbUser!.id,
      kind: 'image',
      filename: 'vektor_edited_image',
      title: prompt.slice(0, 80),
      mimeType: result.mimeType || 'image/png',
      bytes: Buffer.from(result.dataBase64, 'base64'),
      metadata: {
        width: result.width ?? null,
        height: result.height ?? null,
        byteLength: result.byteLength ?? null,
        qualityScore: result.qualityScore ?? null,
      },
    });
    res.status(201).json({ ok: true, artifact });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid image edit request.' });
  }
});

app.post('/api/images/inspect', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { imageBase64, mimeType, expectedAspectRatio } = z
      .object({
        imageBase64: z.string().min(10).max(15_000_000),
        mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']).optional(),
        expectedAspectRatio: z.enum(['1:1', '16:9', '9:16', '4:3', '3:4']).optional(),
      })
      .parse(req.body ?? {});
    const clean = imageBase64.replace(/^data:image\/[^;]+;base64,/, '');
    const inspection = inspectImageBuffer(Buffer.from(clean, 'base64'), mimeType || 'image/png', expectedAspectRatio);
    res.json({ ok: true, inspection });
  } catch (error) {
    res.status(400).json({ ok: false, error: error instanceof Error ? error.message : 'Invalid image payload.' });
  }
});

app.post('/api/images/vector', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { prompt, kindLabel } = z
      .object({
        prompt: z.string().min(2).max(1000),
        kindLabel: z.enum(['logo', 'diagram', 'illustration']).optional(),
      })
      .parse(req.body);
    const { artifact, summary } = await createVectorSvgArtifactFromPrompt({
      userId: req.dbUser!.id,
      conversationId: null,
      prompt,
      kindLabel: kindLabel || 'logo',
    });
    res.status(201).json({ ok: true, artifact, summary });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Vector generation failed.' });
  }
});

// ---------------- ADMIN MODEL MANAGEMENT ----------------
app.get('/api/admin/models', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const models = await getMergedModelProfiles();
    res.json({ models, imageProvider: getImageProviderStatus() });
  } catch {
    res.status(500).json({ error: 'Failed to load model profiles.' });
  }
});

app.get('/api/admin/providers', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  const voiceStatus = getVoiceProviderStatus();
  res.json({
    ok: true,
    image: getImageProviderStatus(),
    imageCandidates: getImageProviderCandidates(),
    discoveredGeminiImageModels: getDiscoveredGeminiImageModels(),
    missingImageConfiguration: getMissingImageConfiguration(),
    imageProviderHealth: getProviderHealthSnapshot(),
    recentImageAttempts: getRecentImageAttempts(),
    tts: getTtsProviderStatus(),
    music: getMusicProviderStatus(),
    voice: {
      available: voiceStatus.liveAvailable || voiceStatus.fallbackAvailable,
      provider: voiceStatus.liveAvailable ? 'Gemini Live' : voiceStatus.fallbackAvailable ? 'Speech Fallback' : 'None',
      model: voiceStatus.liveModel,
      note: `STT: ${voiceStatus.sttProvider} · TTS: ${voiceStatus.ttsProvider} · Live: ${voiceStatus.liveAvailable ? 'ready' : 'unavailable'}`,
    },
    externalProviders: getExternalProvidersStatus(),
    router: {
      paidLlmEnabled: isPaidLlmProvidersEnabled(),
      health: getRouterHealthSnapshot(),
      recentDecisions: getRecentRoutingDecisions(),
      qualitySignals: getQualitySignalsSnapshot(),
    },
    envFlags: {
      hasGeminiKey: Boolean(process.env.GEMINI_API_KEY?.trim()),
      hasImageProviderUrl: Boolean(process.env.IMAGE_PROVIDER_URL?.trim()),
      hasImageProviderApiKey: Boolean(getValidEnvSecret('IMAGE_PROVIDER_API_KEY', 'api_key')),
      hasHfToken: Boolean(getValidHfImageToken()),
      hasCloudflareImage: Boolean(getValidCloudflareImageCreds()),
      hasTogetherKey: Boolean(getValidTogetherApiKey()),
      hasStabilityKey: Boolean(process.env.STABILITY_API_KEY?.trim()),
      hasFalKey: Boolean(process.env.FAL_KEY?.trim()),
      hasReplicateToken: Boolean(process.env.REPLICATE_API_TOKEN?.trim()),
      imageProviderModel: process.env.IMAGE_PROVIDER_MODEL?.trim() || null,
      paidImageEnabled: process.env.ENABLE_PAID_IMAGE_MODELS === 'true',
      paidLlmEnabled: isPaidLlmProvidersEnabled(),
      hasTtsProviderUrl: Boolean(process.env.TTS_PROVIDER_URL?.trim()),
      hasMusicProviderUrl: Boolean(process.env.MUSIC_PROVIDER_URL?.trim()),
      paidMusicEnabled: process.env.ENABLE_PAID_MUSIC_MODELS === 'true',
      paidVoiceEnabled: process.env.ENABLE_PAID_VOICE_MODELS === 'true',
      hasOllamaUrl: Boolean(process.env.OLLAMA_BASE_URL?.trim()),
      hasOpenAiKey: Boolean(process.env.OPENAI_API_KEY?.trim()),
      hasOpenAiCompat: Boolean(process.env.OPENAI_COMPAT_BASE_URL?.trim() && process.env.OPENAI_COMPAT_API_KEY?.trim()),
      hasAnthropicKey: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
      hasDeepSeekKey: Boolean(process.env.DEEPSEEK_API_KEY?.trim()),
      hasQwenKey: Boolean((process.env.QWEN_API_KEY || process.env.DASHSCOPE_API_KEY)?.trim()),
      hasGroqKey: Boolean(process.env.GROQ_API_KEY?.trim()),
      hasOpenRouterKey: Boolean(process.env.OPENROUTER_API_KEY?.trim()),
    },
    setupGuide: {
      image: [
        {
          name: 'Hugging Face Inference (Free / Open-Source)',
          envVars: ['HF_TOKEN (or HUGGINGFACE_API_KEY / IMAGE_PROVIDER_API_KEY)', 'IMAGE_PROVIDER_MODEL (optional, defaults to FLUX.1 Schnell)'],
          notes: 'Prioritized automatically before paid APIs. Supports black-forest-labs/FLUX.1-schnell and SDXL with warm-up retry.',
        },
        {
          name: 'Cloudflare Workers AI (Free-Tier Daily Allowance)',
          envVars: ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'],
          notes: 'Uses @cf/black-forest-labs/flux-1-schnell automatically when both variables are set.',
        },
        {
          name: 'Together AI (FLUX.1 Schnell Free)',
          envVars: ['TOGETHER_API_KEY'],
          notes: 'Uses black-forest-labs/FLUX.1-schnell-Free automatically when configured.',
        },
        {
          name: 'Self-Hosted ComfyUI or AUTOMATIC1111 / Forge',
          envVars: ['IMAGE_PROVIDER_URL'],
          notes: 'Auto-detected via endpoint URL (ComfyUI /prompt, SDAPI /sdapi/v1/txt2img & /img2img).',
        },
        {
          name: 'OpenAI-Compatible Image API',
          envVars: ['IMAGE_PROVIDER_URL', 'IMAGE_PROVIDER_API_KEY', 'IMAGE_PROVIDER_MODEL'],
          notes: 'Supports OpenAI-compatible /v1/images/generations endpoints.',
        },
        {
          name: 'Gemini / OpenAI / Stability / fal.ai / Replicate (Opt-in Paid)',
          envVars: ['ENABLE_PAID_IMAGE_MODELS=true', 'GEMINI_API_KEY (billing-enabled) or OPENAI_API_KEY / STABILITY_API_KEY / FAL_KEY / REPLICATE_API_TOKEN'],
          notes: 'Strictly disabled by default so paid APIs are never activated silently. Gemini Free Tier returns HTTP 429 (limit: 0) on image models.',
        },
      ],
    },
  });
});

app.post('/api/admin/providers/test-image', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  const start = Date.now();
  try {
    const result = await generateRasterImage({
      prompt: 'minimalist cobalt blue geometric cube icon on clean dark background',
      aspectRatio: '1:1',
      skipCache: true,
    });
    const bytesLength = result.byteLength ?? (result.dataBase64 ? Buffer.from(result.dataBase64, 'base64').length : 0);
    res.json({
      ok: result.ok,
      provider: result.provider,
      model: result.model,
      httpCode: result.httpCode ?? null,
      reason: result.reason || (result.ok ? 'ok' : 'provider_error'),
      mimeType: result.mimeType || null,
      width: result.width ?? null,
      height: result.height ?? null,
      bytesLength,
      qualityScore: result.qualityScore ?? null,
      qualityIssues: result.qualityIssues ?? [],
      attempts: result.attempts ?? 0,
      latencyMs: Date.now() - start,
      missingConfiguration: result.ok ? [] : getMissingImageConfiguration(),
      message: result.ok
        ? `Validated ${result.mimeType} (${result.width ?? '?'}x${result.height ?? '?'}, ${bytesLength} bytes, quality ${result.qualityScore ?? '?'}/100)`
        : result.debugError || result.error || 'Provider unavailable.',
    });
  } catch (error) {
    res.status(500).json({
      ok: false,
      latencyMs: Date.now() - start,
      missingConfiguration: getMissingImageConfiguration(),
      message: error instanceof Error ? error.message : 'Image provider probe failed.',
    });
  }
});

app.post('/api/admin/providers/diagnose-images', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const diag = await probeImageProviders();
    res.json({ ok: true, ...diag, recentImageAttempts: getRecentImageAttempts() });
  } catch (error) {
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Image diagnostics failed.',
    });
  }
});

app.post('/api/admin/providers/probe-ollama', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  const result = await probeOllamaStatus();
  res.json(result);
});

app.post('/api/admin/providers/test-all', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const results = await testAllConfiguredProviders();
    res.json({
      ok: true,
      testedAt: new Date().toISOString(),
      results,
      health: getRouterHealthSnapshot(),
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Provider diagnostics failed.',
    });
  }
});

// ─── Encrypted AI Provider Vault (Admin Only, Masked Responses) ──────────────
app.get('/api/admin/providers/keys', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    res.json(getVaultAdminSummary());
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to read provider configuration.',
    });
  }
});

app.put('/api/admin/providers/keys', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const body = z
      .object({
        key: z.string().min(2).max(80),
        value: z.string().min(1).max(4096),
      })
      .parse(req.body);
    if (!isValidProviderKeyName(body.key)) {
      res.status(400).json({ ok: false, error: `Unsupported provider key: ${body.key}` });
      return;
    }
    const saved = await setVaultKey(body.key, body.value);
    res.json({
      ...saved,
      vault: getVaultAdminSummary(),
    });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Could not save provider key.',
    });
  }
});

app.delete('/api/admin/providers/keys/:keyName', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const keyName = String(req.params.keyName);
    if (!isValidProviderKeyName(keyName)) {
      res.status(400).json({ ok: false, error: `Unsupported provider key: ${keyName}` });
      return;
    }
    const removed = await removeVaultKey(keyName);
    res.json({
      ...removed,
      vault: getVaultAdminSummary(),
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Could not remove provider key.',
    });
  }
});

app.put('/api/admin/providers/defaults', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const body = z
      .object({
        freeOnlyMode: z.boolean().optional(),
        defaults: z
          .object({
            chat: z.string().max(40).optional(),
            instant: z.string().max(40).optional(),
            reasoning: z.string().max(40).optional(),
            coding: z.string().max(40).optional(),
            image: z.string().max(40).optional(),
            imageEdit: z.string().max(40).optional(),
            vision: z.string().max(40).optional(),
            voice: z.string().max(40).optional(),
            liveVoice: z.string().max(40).optional(),
            music: z.string().max(40).optional(),
            video: z.string().max(40).optional(),
            local: z.string().max(40).optional(),
          })
          .optional(),
      })
      .parse(req.body);
    await updateVaultDefaults(body);
    res.json(getVaultAdminSummary());
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Could not update default provider routing.',
    });
  }
});

app.post('/api/admin/providers/test/:providerId', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const providerId = String(req.params.providerId);
    const result = await testSingleProvider(providerId);
    res.json(result);
  } catch (err) {
    res.status(500).json({
      ok: false,
      providerId: String(req.params.providerId),
      httpCode: null,
      model: null,
      latencyMs: 0,
      quotaStatus: 'error',
      message: err instanceof Error ? err.message : 'Provider test failed.',
    });
  }
});

app.put('/api/admin/models/:profileId', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const profileId = String(req.params.profileId);
    const body = z
      .object({
        enabled: z.boolean().optional(),
        provider: z.string().max(120).nullable().optional(),
        actualModel: z.string().max(120).nullable().optional(),
        fallbackId: z.string().max(80).nullable().optional(),
        timeoutMs: z.number().int().min(5000).max(180000).nullable().optional(),
      })
      .parse(req.body);
    const updated = await updateModelOverride({
      profileId,
      ...body,
      updatedBy: req.dbUser!.id,
    });
    await logAuditEvent({
      userId: req.dbUser!.id,
      userEmail: req.dbUser!.email,
      action: 'UPDATE_MODEL_PROFILE',
      resource: 'model_profile_overrides',
      details: `${profileId}: ${JSON.stringify(body)}`,
    });
    res.json({ model: updated });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to update model profile.' });
  }
});

app.post('/api/admin/models/:profileId/test', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const result = await testModelProfileConnection(String(req.params.profileId));
    res.json(result);
  } catch (error) {
    res.status(500).json({ ok: false, message: error instanceof Error ? error.message : 'Connection test failed.' });
  }
});

const adminSettingsSchema = z.object({
  appName: z.string().min(1).max(60).optional(),
  logoText: z.string().min(1).max(4).optional(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  defaultModel: z.string().max(80).optional(),
  defaultTheme: z.enum(['dark', 'light']).optional(),
  systemInstructions: z.string().min(5).max(4000).optional(),
  memoryEnabled: z.boolean().optional(),
  webSearchEnabled: z.boolean().optional(),
  voiceEnabled: z.boolean().optional(),
  visionEnabled: z.boolean().optional(),
  maxContextMessages: z.number().int().min(4).max(50).optional(),
  maxRequestsPerMinute: z.number().int().min(5).max(200).optional(),
});

app.put('/api/admin/settings', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const data = adminSettingsSchema.parse(req.body);
    const current = await getOrCreateAppSettings();
    const resolvedDefault = data.defaultModel ? (await resolveProfile(data.defaultModel)).id : undefined;
    const [updated] = await db
      .update(appSettings)
      .set({
        ...(data.appName ? { appName: data.appName } : {}),
        ...(data.logoText ? { logoText: data.logoText } : {}),
        ...(data.accentColor ? { accentColor: data.accentColor } : {}),
        ...(resolvedDefault ? { defaultModel: resolvedDefault } : {}),
        ...(data.defaultTheme ? { defaultTheme: data.defaultTheme } : {}),
        ...(data.systemInstructions ? { systemInstructions: data.systemInstructions } : {}),
        ...(data.memoryEnabled !== undefined ? { memoryEnabled: data.memoryEnabled } : {}),
        ...(data.webSearchEnabled !== undefined ? { webSearchEnabled: data.webSearchEnabled } : {}),
        ...(data.voiceEnabled !== undefined ? { voiceEnabled: data.voiceEnabled } : {}),
        ...(data.visionEnabled !== undefined ? { visionEnabled: data.visionEnabled } : {}),
        ...(data.maxContextMessages !== undefined ? { maxContextMessages: data.maxContextMessages } : {}),
        ...(data.maxRequestsPerMinute !== undefined ? { maxRequestsPerMinute: data.maxRequestsPerMinute } : {}),
        updatedBy: req.dbUser!.id,
        updatedAt: new Date(),
      })
      .where(eq(appSettings.id, current.id))
      .returning();

    invalidateAppSettingsCache();

    await logAuditEvent({
      userId: req.dbUser!.id,
      userEmail: req.dbUser!.email,
      action: 'UPDATE_SETTINGS',
      resource: 'app_settings',
      details: Object.keys(data).join(', '),
    });

    res.json({ settings: updated });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid settings update.' });
  }
});

app.patch('/api/admin/users/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    const data = z
      .object({
        role: z.enum(['user', 'admin']).optional(),
        isActive: z.boolean().optional(),
      })
      .parse(req.body);
    const [updated] = await db
      .update(users)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(users.id, id))
      .returning({
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        isActive: users.isActive,
      });
    if (!updated) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    await logAuditEvent({
      userId: req.dbUser!.id,
      userEmail: req.dbUser!.email,
      action: 'UPDATE_USER',
      resource: 'users',
      details: `User #${id} -> role=${updated.role}, active=${updated.isActive}`,
    });
    res.json({ user: updated });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid user update.' });
  }
});

// Unknown API routes must always return JSON 404 (never fall through to SPA index.html)
app.all(['/api', '/api/*'], (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.status(404).json({
    error: `API endpoint not found: ${req.method} ${req.path}`,
    code: 'api/not-found',
    method: req.method,
    path: req.path,
  });
});

// Centralized error handler (always JSON for /api/* errors, including Multer/body-limit errors)
app.use((err: Error & { code?: string; status?: number; statusCode?: number; type?: string }, req: Request, res: Response, _next: NextFunction) => {
  console.error('Unhandled API error:', { path: req.path, code: err.code, message: err.message });
  if (res.headersSent) return;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (err.code === 'LIMIT_FILE_SIZE' || err.type === 'entity.too.large') {
    res.status(413).json({
      error: 'Uploaded file exceeds the allowed size limit (25 MB per image/video, 60 MB per ZIP archive).',
      code: 'upload/file-too-large',
    });
    return;
  }
  if (err instanceof multer.MulterError) {
    res.status(400).json({
      error: `Upload error: ${err.message}`,
      code: `upload/${err.code || 'invalid'}`,
    });
    return;
  }
  const status = typeof err.status === 'number' ? err.status : typeof err.statusCode === 'number' ? err.statusCode : 500;
  res.status(status >= 400 && status < 600 ? status : 500).json({
    error: status < 500 ? err.message || 'Invalid request.' : 'An unexpected server error occurred.',
    code: status < 500 ? 'request/invalid' : 'server/internal-error',
  });
});

async function ensureSchemaUpgrades() {
  try {
    // Check read-only metadata first so existing columns/tables never trigger unnecessary DDL or permission warnings
    const colCheck = await db.execute(sql`
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'conversations' AND column_name = 'is_pinned'
      LIMIT 1;
    `);
    const hasIsPinned = Array.isArray((colCheck as { rows?: unknown[] }).rows)
      ? (colCheck as { rows: unknown[] }).rows.length > 0
      : Array.isArray(colCheck) && colCheck.length > 0;
    if (!hasIsPinned) {
      await db.execute(sql`ALTER TABLE conversations ADD COLUMN IF NOT EXISTS is_pinned boolean NOT NULL DEFAULT false;`);
    }

    const tblCheck = await db.execute(sql`
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'user_tasks'
      LIMIT 1;
    `);
    const hasUserTasks = Array.isArray((tblCheck as { rows?: unknown[] }).rows)
      ? (tblCheck as { rows: unknown[] }).rows.length > 0
      : Array.isArray(tblCheck) && tblCheck.length > 0;
    if (!hasUserTasks) {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS user_tasks (
          id serial PRIMARY KEY,
          user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          title text NOT NULL,
          description text NOT NULL DEFAULT '',
          category text NOT NULL DEFAULT 'reminder',
          schedule text NOT NULL DEFAULT 'once',
          due_at timestamp,
          status text NOT NULL DEFAULT 'active',
          last_run_at timestamp,
          created_at timestamp NOT NULL DEFAULT now(),
          updated_at timestamp NOT NULL DEFAULT now()
        );
      `);
      await db.execute(sql`CREATE INDEX IF NOT EXISTS user_tasks_user_idx ON user_tasks (user_id, status);`);
    }
  } catch (err) {
    console.warn('Schema upgrade notice:', err instanceof Error ? err.message : err);
  }
}

async function startServer() {
  try {
    const vaultInfo = await loadVaultOnStartup();
    console.log(
      `Provider gateway ready: ${vaultInfo.activeEnvCount} configured key(s) (${vaultInfo.vaultKeysCount} from encrypted vault), Free-Only Mode: ${vaultInfo.freeOnlyMode ? 'ON' : 'OFF'}`
    );
  } catch (err) {
    console.warn('Provider vault startup notice:', err instanceof Error ? err.message : err);
  }
  await ensureSchemaUpgrades();
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      plugins: [
        {
          name: 'vektor-disable-hmr-ws-client',
          enforce: 'post',
          transform(code, id) {
            if (id.split('?', 1)[0].endsWith('/dist/client/client.mjs')) {
              return code
                .replace(
                  'transport.connect(createHMRHandler(handleMessage));',
                  '/* HMR WebSocket disabled in Express middleware mode */'
                )
                .replace(
                  'else throw new SendBeforeConnectError("send was called before connect");',
                  'else return; /* HMR WebSocket disabled in Express middleware mode */'
                );
            }
            return null;
          },
        },
      ],
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    const assetsPath = path.join(distPath, 'assets');
    const STATIC_EXT_RE = /\.(css|js|mjs|cjs|map|png|jpe?g|gif|svg|ico|webp|avif|woff2?|ttf|otf|eot|json|webmanifest|txt|xml)$/i;

    // 1. Hashed build assets: serve with explicit MIME types and immutable caching; never fall back to index.html.
    app.use(
      '/assets',
      express.static(assetsPath, {
        index: false,
        fallthrough: true,
        maxAge: '1y',
        immutable: true,
        setHeaders(res, filePath) {
          if (filePath.endsWith('.css')) {
            res.setHeader('Content-Type', 'text/css; charset=utf-8');
          } else if (filePath.endsWith('.js') || filePath.endsWith('.mjs')) {
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          }
        },
      })
    );
    app.all('/assets/*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.status(404).type('text/plain').send('Asset not found');
    });

    // 2. Top-level static files (icons, manifest, service worker, workbox, etc.)
    app.use(
      express.static(distPath, {
        index: false,
        setHeaders(res, filePath) {
          if (
            filePath.endsWith('index.html') ||
            filePath.endsWith('sw.js') ||
            filePath.endsWith('registerSW.js') ||
            filePath.endsWith('manifest.webmanifest') ||
            /workbox-[^/]+\.js$/i.test(filePath)
          ) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          }
          if (filePath.endsWith('.css')) {
            res.setHeader('Content-Type', 'text/css; charset=utf-8');
          } else if (filePath.endsWith('.js') || filePath.endsWith('.mjs')) {
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          } else if (filePath.endsWith('manifest.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
          }
        },
      })
    );

    // 3. SPA fallback for real HTML navigation routes ONLY — never return index.html for API or missing asset files.
    app.get('*', (req, res) => {
      if (req.path === '/api' || req.path.startsWith('/api/')) {
        res.status(404).json({
          error: `API endpoint not found: ${req.method} ${req.path}`,
          code: 'api/not-found',
        });
        return;
      }
      if (STATIC_EXT_RE.test(req.path)) {
        res.setHeader('Cache-Control', 'no-store');
        res.status(404).type('text/plain').send('Asset not found');
        return;
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  attachVoiceLiveWebSocket(httpServer);
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Vektor server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
