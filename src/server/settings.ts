import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { appSettings, auditLogs, usageLogs, userPreferences } from '../db/schema.ts';

const APP_SETTINGS_TTL_MS = 60_000;
let cachedAppSettings: { value: typeof appSettings.$inferSelect; expiresAt: number } | null = null;

export function invalidateAppSettingsCache() {
  cachedAppSettings = null;
}

export async function getOrCreateAppSettings() {
  if (cachedAppSettings && Date.now() < cachedAppSettings.expiresAt) {
    return cachedAppSettings.value;
  }
  try {
    const rows = await db.select().from(appSettings).limit(1);
    if (rows.length > 0) {
      cachedAppSettings = { value: rows[0], expiresAt: Date.now() + APP_SETTINGS_TTL_MS };
      return rows[0];
    }
    const [created] = await db
      .insert(appSettings)
      .values({
        appName: 'Vektor',
        logoText: 'V',
        accentColor: '#8B5CF6',
        defaultModel: 'gemini-3.5-flash-lite',
        defaultTheme: 'dark',
        systemInstructions:
          'You are an independent, accurate, and thoughtful AI assistant. Communicate clearly in English or Tamil depending on the user’s language. Use deterministic tools for calculations and dates, cite returned web sources with clickable links, and clearly state uncertainty when evidence is incomplete.',
        memoryEnabled: true,
        webSearchEnabled: true,
        voiceEnabled: true,
        visionEnabled: true,
        maxContextMessages: 24,
        maxRequestsPerMinute: 30,
      })
      .returning();
    cachedAppSettings = { value: created, expiresAt: Date.now() + APP_SETTINGS_TTL_MS };
    return created;
  } catch (error) {
    console.error('Failed to load app settings:', error);
    throw new Error('Could not load workspace settings.', { cause: error });
  }
}

export async function getOrCreateUserPreferences(userId: number) {
  try {
    const rows = await db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, userId))
      .limit(1);
    if (rows.length > 0) return rows[0];
    const [created] = await db
      .insert(userPreferences)
      .values({ userId })
      .onConflictDoNothing()
      .returning();
    if (created) return created;
    const [again] = await db
      .select()
      .from(userPreferences)
      .where(eq(userPreferences.userId, userId))
      .limit(1);
    return again;
  } catch (error) {
    console.error('Failed to load user preferences:', error);
    throw new Error('Could not load user preferences.', { cause: error });
  }
}

export async function logAuditEvent(params: {
  userId: number | null;
  userEmail?: string | null;
  action: string;
  resource: string;
  details?: string;
}) {
  try {
    await db.insert(auditLogs).values({
      userId: params.userId,
      userEmail: params.userEmail ?? null,
      action: params.action,
      resource: params.resource,
      details: params.details?.slice(0, 500) ?? null,
    });
  } catch (error) {
    console.warn('Audit log write failed:', error instanceof Error ? error.message : error);
  }
}

export async function logUsageEvent(params: {
  userId: number | null;
  endpoint: string;
  model: string;
  mode?: string;
  status: 'completed' | 'interrupted' | 'error';
  durationMs: number;
  toolCount?: number;
  webSearchUsed?: boolean;
  errorMessage?: string;
}) {
  try {
    await db.insert(usageLogs).values({
      userId: params.userId,
      endpoint: params.endpoint,
      model: params.model,
      mode: params.mode ?? 'standard',
      status: params.status,
      durationMs: params.durationMs,
      toolCount: params.toolCount ?? 0,
      webSearchUsed: params.webSearchUsed ?? false,
      errorMessage: params.errorMessage?.slice(0, 500) ?? null,
    });
  } catch (error) {
    console.warn('Usage log write failed:', error instanceof Error ? error.message : error);
  }
}
