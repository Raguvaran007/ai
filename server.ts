import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { createServer as createViteServer } from 'vite';
import multer from 'multer';
import { and, count, desc, eq, ilike, or, sql } from 'drizzle-orm';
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
  users,
  voiceHistory,
  webSearchHistory,
} from './src/db/schema.ts';
import { type AuthRequest, requireAdmin, requireAuth } from './src/middleware/auth.ts';
import firebaseConfig from './firebase-applet-config.json';
import { ai, audioAi, classifyAiError, embedTexts } from './src/server/ai-client.ts';
import {
  type ArtifactKind,
  artifactRowToDTO,
  convertExistingArtifact,
  createVectorSvgArtifactFromPrompt,
  getArtifactAbsolutePath,
  getArtifactVersionHistory,
  persistArtifact,
  reviseExistingArtifact,
} from './src/server/artifacts.ts';
import {
  companionCharacterMemories,
  companionFamilyProfiles,
  companionGallery,
} from './src/db/schema.ts';
import {
  COMPANION_PERSONALITIES,
  COMPANION_PRESET_AVATARS,
  COMPANION_VOICES,
  NILA_DEFAULT_PROFILE,
  buildVoiceStylePrompt,
  deleteCompanionAvatar,
  deleteFamilyMember,
  generateCompanionAvatar,
  getCompanionAvatarHistory,
  getCompanionCharacterMemories,
  getCompanionFamilyProfiles,
  getCompanionPreferences,
  getOrCreateCompanionProfile,
  parseVoiceSettings,
  readCompanionAvatarFile,
  saveCompanionAvatarBytes,
  updateCompanionProfile,
  upsertCompanionPreferences,
  upsertFamilyMember,
} from './src/server/companion.ts';
import {
  COMPANION_GALLERY_CATEGORIES,
  type CompanionGalleryCategory,
  deleteAllGeneratedGalleryItems,
  deleteCompanionGalleryItem,
  generateAndSaveCompanionImage,
  generateAndSaveCompanionSong,
  generateAndSaveCompanionVoiceMessage,
  getMusicProviderStatus,
  listCompanionGallery,
  markGalleryItemPlayed,
  readCompanionGalleryFile,
  resolveSafeGalleryPath,
  saveCompanionGalleryBytes,
  saveSharedSongToGallery,
  searchAndSaveNaturePhotos,
  searchAuthorizedSongs,
  updateCompanionGalleryItem,
} from './src/server/companion-media.ts';
import { ALLOWED_EXTENSIONS, extractDocumentText, getExtension, splitIntoChunks } from './src/server/documents.ts';
import { editRasterImage, generateRasterImage } from './src/server/image-provider.ts';
import {
  getImageProviderStatus,
  getMergedModelProfiles,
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
  'https://vektor-a.ai.studio',
  'https://vektor-a-1006009310920.asia-southeast1.run.app',
  'https://ais-pre-n23skmygrcc6l3sno5oifa-421833694105.asia-southeast1.run.app',
  'https://ais-dev-n23skmygrcc6l3sno5oifa-421833694105.asia-southeast1.run.app',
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
      getMergedModelProfiles(),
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
      imageGenerationNote: imgStatus.note,
      imageProvider: imgStatus.provider,
    });
  } catch {
    res.status(500).json({ error: 'Failed to load workspace configuration.' });
  }
});

app.get('/api/models', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    const models = await getMergedModelProfiles();
    res.json({ models, imageProvider: getImageProviderStatus() });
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
    imageProvider: getImageProviderStatus().provider,
    imageAvailable: getImageProviderStatus().available,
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

app.get('/api/distribution', async (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const localApk = await findLocalApk();
  const envApkUrl = (process.env.ANDROID_APK_DOWNLOAD_URL || '').trim();
  const validEnvUrl = /^https:\/\/[^\s]+$/i.test(envApkUrl) ? envApkUrl : null;
  const apkAvailable = Boolean(localApk || validEnvUrl);

  res.json({
    webAppUrl: 'https://vektor-a.ai.studio',
    appName: 'Vektor AI',
    packageId: 'com.vektor.ai',
    version: '1.0.0',
    firebaseProjectId: firebaseConfig.projectId,
    androidApk: {
      available: apkAvailable,
      downloadUrl: localApk ? '/api/download/android' : validEnvUrl,
      source: localApk ? 'hosted-file' : validEnvUrl ? 'external-release' : 'none',
      fileSizeBytes: localApk?.sizeBytes ?? null,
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
});

app.put('/api/preferences', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = prefsSchema.parse(req.body);
    await getOrCreateUserPreferences(req.dbUser!.id);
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
        updatedAt: new Date(),
      })
      .where(eq(userPreferences.userId, req.dbUser!.id))
      .returning();
    res.json({ preferences: updated });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid preferences payload.' });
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

    const conditions = [eq(conversations.userId, req.dbUser!.id)];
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
      .orderBy(desc(conversations.updatedAt))
      .limit(100);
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
    res.json({ deleted: true });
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

    const [savedAssistantMsg] = await db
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

app.post('/api/voice/transcribe', requireAuth, async (req: AuthRequest, res: Response) => {
  const start = Date.now();
  try {
    const schema = z.object({
      audioBase64: z.string().min(10).max(12_000_000),
      mimeType: z.string().max(80).default('audio/webm'),
      language: z.string().max(20).optional(),
    });
    const { audioBase64, mimeType, language } = schema.parse(req.body);
    const normalizedMime = mimeType.split(';')[0].trim() || 'audio/webm';

    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        { type: 'audio', data: audioBase64, mime_type: normalizedMime as 'audio/webm' },
        {
          type: 'text',
          text:
            language === 'ta-IN'
              ? 'Transcribe this speech accurately in Tamil or mixed Tamil-English.'
              : 'Transcribe this speech accurately in its spoken language (English or Tamil).',
        },
      ],
      store: false,
    });

    const transcript = (interaction.output_text ?? '').trim();
    const durationMs = Date.now() - start;

    await db.insert(voiceHistory).values({
      userId: req.dbUser!.id,
      direction: 'stt',
      language: language ?? 'auto',
      transcript: transcript || '(No speech detected)',
      durationMs,
    });

    res.json({ transcript, durationMs });
  } catch (error) {
    console.error('Transcription error:', error);
    res.status(500).json({ error: error instanceof Error ? error.message : 'Speech recognition failed.' });
  }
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

// ---------------- AI COMPANION ----------------
const companionProfilePatchSchema = z.object({
  companionName: z.string().min(1).max(60).optional(),
  characterAge: z.number().int().min(18).max(80).optional(),
  gender: z.string().min(1).max(30).optional(),
  birthday: z.string().min(1).max(60).optional(),
  hometown: z.string().min(1).max(80).optional(),
  familyBackground: z.string().max(1200).optional(),
  fictionalBiography: z.string().max(1200).optional(),
  hobbies: z.string().max(400).optional(),
  favoriteThings: z.string().max(600).optional(),
  nicknamePreference: z.string().max(120).optional(),
  appearanceDescription: z.string().max(1000).optional(),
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
});

const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 3 * 1024 * 1024 },
});

const galleryUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 6 * 1024 * 1024 },
});

const VALID_GALLERY_CATEGORIES = new Set<string>(COMPANION_GALLERY_CATEGORIES.map((c) => c.id));

app.get('/api/companion/profile', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.dbUser!.id;
    const profile = await getOrCreateCompanionProfile(userId);
    const [prefRows, avatarHistory, familyMembers, characterMemories] = await Promise.all([
      getCompanionPreferences(profile.id, userId),
      getCompanionAvatarHistory(profile.id, userId),
      getCompanionFamilyProfiles(profile.id, userId),
      getCompanionCharacterMemories(profile.id, userId),
    ]);
    const preferences: Record<string, string> = {};
    for (const r of prefRows) preferences[r.preferenceKey] = r.preferenceValue;
    res.json({
      profile,
      preferences,
      avatarHistory,
      familyMembers,
      characterMemories,
      personalities: COMPANION_PERSONALITIES,
      voices: COMPANION_VOICES,
      presetAvatars: COMPANION_PRESET_AVATARS,
      galleryCategories: COMPANION_GALLERY_CATEGORIES,
      imageProvider: getImageProviderStatus(),
      musicProvider: getMusicProviderStatus(),
      ttsProvider: getTtsProviderStatus(),
    });
  } catch (err) {
    console.error('Companion profile GET error:', err);
    res.status(500).json({ error: 'Failed to load companion profile.' });
  }
});

app.put('/api/companion/profile', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const patch = companionProfilePatchSchema.parse(req.body ?? {});
    const updated = await updateCompanionProfile(req.dbUser!.id, patch);
    const avatarHistory = await getCompanionAvatarHistory(updated.id, req.dbUser!.id);
    res.json({ profile: updated, avatarHistory });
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

app.post('/api/companion/reset-nila', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const updated = await updateCompanionProfile(req.dbUser!.id, { ...NILA_DEFAULT_PROFILE });
    const [familyMembers, characterMemories] = await Promise.all([
      getCompanionFamilyProfiles(updated.id, req.dbUser!.id),
      getCompanionCharacterMemories(updated.id, req.dbUser!.id),
    ]);
    res.json({ profile: updated, familyMembers, characterMemories });
  } catch {
    res.status(500).json({ error: 'Failed to reset to Nila profile.' });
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
    const favoritesOnly = req.query.favoritesOnly === 'true';
    const items = await listCompanionGallery({
      userId: req.dbUser!.id,
      companionId: profile.id,
      category,
      search,
      date,
      favoritesOnly,
    });
    res.json({
      items,
      categories: COMPANION_GALLERY_CATEGORIES,
      imageProvider: getImageProviderStatus(),
      musicProvider: getMusicProviderStatus(),
    });
  } catch {
    res.status(500).json({ error: 'Failed to load private gallery.' });
  }
});

app.post('/api/companion/gallery/upload', requireAuth, galleryUpload.single('file'), async (req: AuthRequest, res: Response) => {
  try {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Please select a file to upload.' });
      return;
    }
    const allowedImages = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
    const allowedAudio = ['audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/mp3', 'audio/ogg', 'audio/webm'];
    const isImage = allowedImages.includes(file.mimetype);
    const isAudio = allowedAudio.includes(file.mimetype);
    if (!isImage && !isAudio) {
      res.status(400).json({ error: 'Only PNG/JPEG/WebP/GIF images or WAV/MP3/OGG/WebM audio files are permitted.' });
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

    const item = await saveCompanionGalleryBytes({
      userId: req.dbUser!.id,
      companionId: profile.id,
      category,
      mediaType: isAudio ? 'audio' : 'image',
      title,
      caption: String(req.body?.caption || '').slice(0, 300),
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
      res.status(result.reason === 'mature_mode_locked' ? 403 : 503).json(result);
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
    const { prompt } = z.object({ prompt: z.string().min(2).max(800) }).parse(req.body ?? {});
    const [existing] = await db
      .select()
      .from(companionGallery)
      .where(and(eq(companionGallery.id, id), eq(companionGallery.userId, req.dbUser!.id)))
      .limit(1);
    if (!existing || existing.mediaType !== 'image' || !existing.storageKey) {
      res.status(404).json({ error: 'Source photo not found.' });
      return;
    }
    const status = getImageProviderStatus();
    if (!status.available) {
      res.status(503).json({ ok: false, reason: 'not_configured', error: status.note });
      return;
    }
    const absPath = resolveSafeGalleryPath(req.dbUser!.id, existing.storageKey);
    const bytes = await fs.readFile(absPath);
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const fullPrompt = `${profile.companionName} fictional adult character. Appearance: ${profile.appearanceDescription}. Requested edit: ${prompt}. Keep face, eyes, and hairstyle consistent.`;
    const edited = await editRasterImage({
      prompt: fullPrompt,
      imageBase64: bytes.toString('base64'),
      mimeType: existing.mimeType || 'image/png',
    });
    if (!edited.ok || !edited.dataBase64) {
      res.status(502).json({ ok: false, reason: edited.reason, error: edited.error || 'Image editing failed.' });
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

app.post('/api/companion/gallery/voice', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { text, language, conversationId } = z
      .object({
        text: z.string().min(1).max(1200),
        language: z.enum(['en-US', 'ta-IN']).optional(),
        conversationId: z.number().int().optional(),
      })
      .parse(req.body ?? {});
    const profile = await getOrCreateCompanionProfile(req.dbUser!.id);
    const prefRows = await getCompanionPreferences(profile.id, req.dbUser!.id);
    const prefsMap: Record<string, string> = {};
    for (const r of prefRows) prefsMap[r.preferenceKey] = r.preferenceValue;
    const voicePrefs = parseVoiceSettings(prefsMap);

    const resolvedLang: 'en-US' | 'ta-IN' =
      language ||
      (voicePrefs.voiceLanguage === 'ta-IN'
        ? 'ta-IN'
        : voicePrefs.voiceLanguage === 'en-US'
          ? 'en-US'
          : profile.preferredLanguage === 'ta' || /[\u0B80-\u0BFF]/.test(text)
            ? 'ta-IN'
            : 'en-US');

    const result = await generateAndSaveCompanionVoiceMessage({
      userId: req.dbUser!.id,
      companionId: profile.id,
      conversationId: conversationId ?? null,
      text,
      voiceId: (profile.voiceId as 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr') || 'Kore',
      language: resolvedLang,
      companionName: profile.companionName,
      gender: profile.gender,
      tone: voicePrefs.voiceTone,
      speed: voicePrefs.voiceSpeed,
      pitch: voicePrefs.voicePitch,
    });
    if (!result.ok) {
      res.status(502).json(result);
      return;
    }
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid voice message request.' });
  }
});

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

app.post('/api/companion/music/sing', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      title: z.string().min(2).max(100),
      lyrics: z.string().min(4).max(2000),
      prompt: z.string().max(400).optional(),
      mood: z.string().max(40).optional(),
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

app.get('/api/companion/gallery/:id/file', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid media ID.' });
      return;
    }
    const file = await readCompanionGalleryFile(req.dbUser!.id, id);
    if (!file) {
      res.status(404).json({ error: 'Media item not found.' });
      return;
    }
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Accept-Ranges', 'bytes');

    const total = file.bytes.length;
    const range = req.headers.range;
    if (range && file.mimeType.startsWith('audio/')) {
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
      }
    }
    res.setHeader('Content-Length', String(total));
    res.send(file.bytes);
  } catch {
    res.status(500).json({ error: 'Failed to serve media file.' });
  }
});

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

// ---------------- IMAGES (REAL PROVIDER + VECTOR SVG STUDIO) ----------------
app.post('/api/images/generate', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { prompt, aspectRatio } = z
      .object({
        prompt: z.string().min(2).max(2000),
        aspectRatio: z.enum(['1:1', '16:9', '9:16', '4:3', '3:4']).optional(),
      })
      .parse(req.body);
    const result = await generateRasterImage({ prompt, aspectRatio });
    if (!result.ok || !result.dataBase64) {
      res.status(result.reason === 'requires_paid_key' ? 501 : 502).json({
        ok: false,
        reason: result.reason,
        provider: result.provider,
        model: result.model,
        error: result.error || 'Raster image provider unavailable.',
      });
      return;
    }
    const artifact = await persistArtifact({
      userId: req.dbUser!.id,
      kind: 'image',
      filename: 'vektor_generated_image',
      title: prompt.slice(0, 80),
      mimeType: result.mimeType || 'image/png',
      bytes: Buffer.from(result.dataBase64, 'base64'),
      metadata: { provider: result.provider, model: result.model, aspectRatio },
    });
    res.status(201).json({ ok: true, artifact });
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
    const result = await editRasterImage({ prompt, imageBase64, mimeType });
    if (!result.ok || !result.dataBase64) {
      res.status(result.reason === 'requires_paid_key' ? 501 : 502).json({
        ok: false,
        reason: result.reason,
        provider: result.provider,
        model: result.model,
        error: result.error || 'Image edit provider unavailable.',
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
      metadata: { provider: result.provider, model: result.model },
    });
    res.status(201).json({ ok: true, artifact });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid image edit request.' });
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

// Centralized error handler (always JSON for /api/* errors)
app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
  console.error('Unhandled API error:', { path: req.path, message: err.message });
  if (res.headersSent) return;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.status(500).json({
    error: 'An unexpected server error occurred.',
    code: 'server/internal-error',
  });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      plugins: [
        {
          name: 'vektor-disable-hmr-ws-client',
          enforce: 'post',
          transform(code, id) {
            if (id.split('?', 1)[0].endsWith('/dist/client/client.mjs')) {
              return code.replace(
                'transport.connect(createHMRHandler(handleMessage));',
                '/* HMR WebSocket disabled in Express middleware mode */'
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
    app.use(
      express.static(distPath, {
        setHeaders(res, filePath) {
          if (filePath.endsWith('sw.js') || filePath.endsWith('registerSW.js') || filePath.endsWith('manifest.webmanifest')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
          if (filePath.endsWith('manifest.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
          }
        },
      })
    );
    app.get('*', (req, res) => {
      if (req.path === '/api' || req.path.startsWith('/api/')) {
        res.status(404).json({
          error: `API endpoint not found: ${req.method} ${req.path}`,
          code: 'api/not-found',
        });
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Vektor server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
