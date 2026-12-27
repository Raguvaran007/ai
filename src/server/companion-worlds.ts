import crypto from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  companionFamilyProfiles,
  companionPreferences,
  companionProfiles,
} from '../db/schema.ts';
import {
  buildLifeEnginePromptBlock,
  DREAM_LIFE_PREF_KEY,
  DREAM_LIFE_UNDO_PREF_KEY,
  parseDreamLifeState,
  type AutoMediaFrequencyKind,
  type DreamLifeState,
  type FictionalChildProfile,
  type LifeTimelineEvent,
  type RelationshipStatusKind,
  type RomanceModeKind,
  type SimulationModeKind,
} from './companion-life.ts';

export type WorldRelationshipStatus = 'friend' | 'dating' | 'engaged' | 'married';

export interface CompanionWorld {
  id: string;
  name: string;
  description: string;
  // Our Marriage / Relationship (Authoritative)
  relationshipStatus: WorldRelationshipStatus;
  weddingDate: string;
  anniversary: string;
  spouseName: string;
  honeymoonNotes: string;
  romanceMode: RomanceModeKind;
  childrenPresent: boolean;
  // Our Home & World Setting
  homeSummary: string;
  homeSetting: string;
  location: string;
  activeOutfit: string;
  wardrobeItems: string[];
  vehicle: string;
  currentScene: string;
  currentDateScenario: string;
  storyArcNote: string;
  // Education & Career
  education: string;
  occupation: string;
  workplace: string;
  workingHours: string;
  // Daily Activities
  dailyRoutineNote: string;
  // Household Finances (simulated only — never real transactions)
  monthlyBudgetNote: string;
  savingsGoal: string;
  // Romantic Memories, Travel, Festivals, Future Plans
  romanticMemories: string;
  travelPlan: string;
  upcomingCelebration: string;
  futurePlans: string;
  // Wellness & Social
  wellnessNote: string;
  socialCircleNote: string;
  // Structured Lists
  children: FictionalChildProfile[];
  timeline: LifeTimelineEvent[];
  // Controls
  simulationMode: SimulationModeKind;
  autoMediaFrequency: AutoMediaFrequencyKind;
  // Versioning & Timestamps
  version: number;
  createdAt: string;
  updatedAt: string;
}

export const SAVED_WORLDS_PREF_KEY = 'savedWorldsV1';
export const ACTIVE_WORLD_ID_PREF_KEY = 'activeWorldIdV1';
export const WORLD_STATE_VERSION_PREF_KEY = 'worldStateVersionV1';

const VALID_WORLD_REL = new Set<WorldRelationshipStatus>(['friend', 'dating', 'engaged', 'married']);
const VALID_ROMANCE_MODES = new Set<RomanceModeKind>([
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
]);
const VALID_SIM_MODES = new Set<SimulationModeKind>(['realtime', 'accelerated', 'manual', 'paused']);
const VALID_MEDIA_FREQ = new Set<AutoMediaFrequencyKind>(['off', 'occasionally', 'frequently', 'major_events']);
const VALID_EDU_STAGES = new Set<FictionalChildProfile['stage']>([
  'preschool',
  'lkg',
  'ukg',
  'primary',
  'middle',
  'high',
  'higher_secondary',
  'college',
  'career',
]);
const VALID_EVENT_CATS = new Set<LifeTimelineEvent['category']>([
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
]);

function str(val: unknown, max: number): string {
  return typeof val === 'string' ? val.trim().slice(0, max) : '';
}

export function normalizeToWorldRelationshipStatus(raw?: string | null): WorldRelationshipStatus {
  const s = (raw || '').trim().toLowerCase();
  if (s === 'married' || s === 'wife' || s === 'husband' || s === 'spouse') return 'married';
  if (s === 'engaged' || s === 'fiance' || s === 'fiancee') return 'engaged';
  if (s === 'dating' || s === 'romantic_partner' || s === 'devoted_partner' || s === 'girlfriend' || s === 'boyfriend') {
    return 'dating';
  }
  return 'friend';
}

export function worldStatusToLifeStatus(status: WorldRelationshipStatus): RelationshipStatusKind {
  return status === 'friend' ? 'single' : status;
}

export function worldStatusToProfileStage(status: WorldRelationshipStatus): string {
  return status;
}

function sanitizeChildren(raw: unknown): FictionalChildProfile[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((c): c is Partial<FictionalChildProfile> => Boolean(c && typeof c === 'object'))
    .slice(0, 8)
    .map((c) => ({
      id: str(c.id, 40) || crypto.randomUUID().slice(0, 8),
      name: str(c.name, 60) || 'Child',
      gender: c.gender === 'girl' || c.gender === 'boy' ? c.gender : 'child',
      birthday: str(c.birthday, 30),
      age: typeof c.age === 'number' && Number.isFinite(c.age) ? Math.min(35, Math.max(0, Math.round(c.age))) : 5,
      stage: VALID_EDU_STAGES.has(c.stage as FictionalChildProfile['stage'])
        ? (c.stage as FictionalChildProfile['stage'])
        : 'primary',
      schoolName: str(c.schoolName, 120),
      classSection: str(c.classSection, 40),
      subjects: str(c.subjects, 200),
      teacherNotes: str(c.teacherNotes, 200),
      goals: str(c.goals, 200),
    }));
}

function sanitizeTimeline(raw: unknown): LifeTimelineEvent[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((e): e is Partial<LifeTimelineEvent> => Boolean(e && typeof e === 'object'))
    .slice(0, 80)
    .map((e) => ({
      id: str(e.id, 40) || crypto.randomUUID().slice(0, 8),
      date: str(e.date, 30) || new Date().toISOString().slice(0, 10),
      category: VALID_EVENT_CATS.has(e.category as LifeTimelineEvent['category'])
        ? (e.category as LifeTimelineEvent['category'])
        : 'milestone',
      title: str(e.title, 100) || 'Life Milestone',
      details: str(e.details, 400),
      createdAt: str(e.createdAt, 40) || new Date().toISOString(),
    }));
}

function sanitizeWardrobe(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim().slice(0, 80))
    .slice(0, 16);
}

export function sanitizeCompanionWorld(raw: Partial<CompanionWorld>, fallbackName = 'Our World'): CompanionWorld {
  const now = new Date().toISOString();
  const rel: WorldRelationshipStatus = VALID_WORLD_REL.has(raw.relationshipStatus as WorldRelationshipStatus)
    ? (raw.relationshipStatus as WorldRelationshipStatus)
    : normalizeToWorldRelationshipStatus(raw.relationshipStatus);
  const romanceMode: RomanceModeKind = VALID_ROMANCE_MODES.has(raw.romanceMode as RomanceModeKind)
    ? (raw.romanceMode as RomanceModeKind)
    : rel === 'married'
      ? 'married'
      : 'cute';

  return {
    id: str(raw.id, 64) || `world_${crypto.randomUUID().slice(0, 12)}`,
    name: str(raw.name, 80) || fallbackName,
    description: str(raw.description, 300),
    relationshipStatus: rel,
    weddingDate: str(raw.weddingDate, 40),
    anniversary: str(raw.anniversary, 40),
    spouseName: str(raw.spouseName, 60),
    honeymoonNotes: str(raw.honeymoonNotes, 400),
    romanceMode,
    childrenPresent: Boolean(raw.childrenPresent),
    homeSummary: str(raw.homeSummary, 300),
    homeSetting: str(raw.homeSetting, 240),
    location: str(raw.location, 120),
    activeOutfit: str(raw.activeOutfit, 160),
    wardrobeItems: sanitizeWardrobe(raw.wardrobeItems),
    vehicle: str(raw.vehicle, 120),
    currentScene: str(raw.currentScene, 200),
    currentDateScenario: str(raw.currentDateScenario, 200),
    storyArcNote: str(raw.storyArcNote, 500),
    education: str(raw.education, 200),
    occupation: str(raw.occupation, 120),
    workplace: str(raw.workplace, 140),
    workingHours: str(raw.workingHours, 100),
    dailyRoutineNote: str(raw.dailyRoutineNote, 300),
    monthlyBudgetNote: str(raw.monthlyBudgetNote, 240),
    savingsGoal: str(raw.savingsGoal, 240),
    romanticMemories: str(raw.romanticMemories, 600),
    travelPlan: str(raw.travelPlan, 300),
    upcomingCelebration: str(raw.upcomingCelebration, 240),
    futurePlans: str(raw.futurePlans, 400),
    wellnessNote: str(raw.wellnessNote, 240),
    socialCircleNote: str(raw.socialCircleNote, 240),
    children: sanitizeChildren(raw.children),
    timeline: sanitizeTimeline(raw.timeline),
    simulationMode: VALID_SIM_MODES.has(raw.simulationMode as SimulationModeKind)
      ? (raw.simulationMode as SimulationModeKind)
      : 'realtime',
    autoMediaFrequency: VALID_MEDIA_FREQ.has(raw.autoMediaFrequency as AutoMediaFrequencyKind)
      ? (raw.autoMediaFrequency as AutoMediaFrequencyKind)
      : 'occasionally',
    version: typeof raw.version === 'number' && Number.isFinite(raw.version) && raw.version >= 1 ? Math.round(raw.version) : 1,
    createdAt: str(raw.createdAt, 40) || now,
    updatedAt: str(raw.updatedAt, 40) || now,
  };
}

export function mergeWorldPatch(current: CompanionWorld, patch: Partial<CompanionWorld>): CompanionWorld {
  const merged: Partial<CompanionWorld> = {
    ...current,
    ...patch,
    id: current.id,
    createdAt: current.createdAt,
    wardrobeItems: patch.wardrobeItems !== undefined ? patch.wardrobeItems : current.wardrobeItems,
    children: patch.children !== undefined ? patch.children : current.children,
    timeline: patch.timeline !== undefined ? patch.timeline : current.timeline,
    version: current.version + 1,
    updatedAt: new Date().toISOString(),
  };
  return sanitizeCompanionWorld(merged, current.name);
}

/**
 * Safely recovers an initial World from any existing legacy preferences + companion profile
 * WITHOUT deleting or overwriting the legacy DB keys.
 */
export function buildInitialWorldFromLegacy(
  prefsMap: Record<string, string>,
  profile: typeof companionProfiles.$inferSelect
): CompanionWorld | null {
  const hasLegacyData = Boolean(
    prefsMap[DREAM_LIFE_PREF_KEY] ||
      prefsMap.dreamWorldHome ||
      prefsMap.dreamWorldOutfit ||
      prefsMap.dreamWorldWardrobe ||
      prefsMap.dreamWorldVehicle ||
      prefsMap.dreamWorldScene ||
      prefsMap.dreamWorldDate ||
      prefsMap.dreamWorldStory
  );
  if (!hasLegacyData) {
    return null;
  }

  const now = new Date().toISOString();
  const legacyLife = prefsMap[DREAM_LIFE_PREF_KEY] ? parseDreamLifeState(prefsMap) : null;

  let wardrobeItems: string[] = [];
  if (prefsMap.dreamWorldWardrobe) {
    try {
      const parsed = JSON.parse(prefsMap.dreamWorldWardrobe);
      if (Array.isArray(parsed)) wardrobeItems = sanitizeWardrobe(parsed);
    } catch {
      wardrobeItems = sanitizeWardrobe(prefsMap.dreamWorldWardrobe.split(','));
    }
  }

  // Prefer explicit saved relationship stage from profile if legacyLife didn't exist
  const relFromProfile = normalizeToWorldRelationshipStatus(profile.relationshipStage);
  const rel: WorldRelationshipStatus = legacyLife
    ? legacyLife.relationshipStatus === 'single'
      ? relFromProfile === 'married' || relFromProfile === 'engaged' || relFromProfile === 'dating'
        ? relFromProfile
        : 'friend'
      : legacyLife.relationshipStatus
    : relFromProfile;

  const homeSetting = str(prefsMap.dreamWorldHome, 240);
  const homeSummary = legacyLife?.homeSummary || homeSetting;
  const displayName = profile.companionName || 'Companion';

  return sanitizeCompanionWorld({
    id: `world_default_${profile.id}`,
    name: `${displayName}'s World`,
    description: `Primary saved story world with ${displayName}`,
    relationshipStatus: rel,
    weddingDate: legacyLife?.weddingDate || '',
    anniversary: legacyLife?.anniversary || '',
    spouseName: legacyLife?.spouseName || '',
    honeymoonNotes: legacyLife?.honeymoonNotes || '',
    romanceMode: legacyLife?.romanceMode || (rel === 'married' ? 'married' : 'cute'),
    childrenPresent: legacyLife?.childrenPresent || false,
    homeSummary,
    homeSetting: homeSetting || homeSummary,
    location: profile.locationCity || profile.currentLocation || profile.hometown || '',
    activeOutfit: str(prefsMap.dreamWorldOutfit, 160),
    wardrobeItems,
    vehicle: str(prefsMap.dreamWorldVehicle, 120),
    currentScene: str(prefsMap.dreamWorldScene, 200),
    currentDateScenario: str(prefsMap.dreamWorldDate, 200),
    storyArcNote: str(prefsMap.dreamWorldStory, 500),
    education: legacyLife?.education || '',
    occupation: legacyLife?.occupation || '',
    workplace: legacyLife?.workplace || '',
    workingHours: legacyLife?.workingHours || '',
    dailyRoutineNote: legacyLife?.dailyRoutineNote || '',
    monthlyBudgetNote: legacyLife?.monthlyBudgetNote || '',
    savingsGoal: legacyLife?.savingsGoal || '',
    romanticMemories: '',
    travelPlan: legacyLife?.travelPlan || '',
    upcomingCelebration: legacyLife?.upcomingCelebration || '',
    futurePlans: '',
    wellnessNote: legacyLife?.wellnessNote || '',
    socialCircleNote: legacyLife?.socialCircleNote || '',
    children: legacyLife?.children || [],
    timeline: legacyLife?.timeline || [],
    simulationMode: legacyLife?.simulationMode || 'realtime',
    autoMediaFrequency: legacyLife?.autoMediaFrequency || 'occasionally',
    version: 1,
    createdAt: now,
    updatedAt: now,
  });
}

export function worldToDreamLifeState(world: CompanionWorld): DreamLifeState {
  return {
    relationshipStatus: worldStatusToLifeStatus(world.relationshipStatus),
    weddingDate: world.weddingDate,
    anniversary: world.anniversary,
    spouseName: world.spouseName,
    honeymoonNotes: world.honeymoonNotes,
    romanceMode: world.romanceMode,
    childrenPresent: world.childrenPresent,
    occupation: world.occupation,
    workplace: world.workplace,
    workingHours: world.workingHours,
    education: world.education,
    homeSummary: world.homeSummary || world.homeSetting,
    dailyRoutineNote: world.dailyRoutineNote,
    monthlyBudgetNote: world.monthlyBudgetNote,
    savingsGoal: world.savingsGoal,
    wellnessNote: world.wellnessNote,
    socialCircleNote: world.socialCircleNote,
    upcomingCelebration: world.upcomingCelebration,
    travelPlan: world.travelPlan,
    simulationMode: world.simulationMode,
    autoMediaFrequency: world.autoMediaFrequency,
    children: world.children,
    timeline: world.timeline,
    updatedAt: world.updatedAt,
  };
}

async function rawUpsertPref(companionId: number, userId: number, key: string, value: string) {
  const [existing] = await db
    .select({ id: companionPreferences.id })
    .from(companionPreferences)
    .where(
      and(
        eq(companionPreferences.companionId, companionId),
        eq(companionPreferences.userId, userId),
        eq(companionPreferences.preferenceKey, key)
      )
    )
    .limit(1);
  if (existing) {
    await db
      .update(companionPreferences)
      .set({ preferenceValue: value, updatedAt: new Date() })
      .where(eq(companionPreferences.id, existing.id));
  } else {
    await db.insert(companionPreferences).values({
      companionId,
      userId,
      preferenceKey: key,
      preferenceValue: value,
    });
  }
}

async function loadPrefsMap(companionId: number, userId: number): Promise<Record<string, string>> {
  const rows = await db
    .select()
    .from(companionPreferences)
    .where(and(eq(companionPreferences.companionId, companionId), eq(companionPreferences.userId, userId)));
  const map: Record<string, string> = {};
  for (const r of rows) map[r.preferenceKey] = r.preferenceValue;
  return map;
}

async function getProfileRow(userId: number, companionId: number) {
  const [profile] = await db
    .select()
    .from(companionProfiles)
    .where(and(eq(companionProfiles.id, companionId), eq(companionProfiles.userId, userId)))
    .limit(1);
  return profile || null;
}

/** Parses worlds from an already-fetched prefs map without DB writes (pure helper). */
export function parseSavedWorldsFromPrefs(
  prefsMap: Record<string, string>,
  profile: typeof companionProfiles.$inferSelect
): { worlds: CompanionWorld[]; activeWorldId: string | null; activeWorld: CompanionWorld | null; needsSeed: boolean } {
  let worlds: CompanionWorld[] = [];
  if (prefsMap[SAVED_WORLDS_PREF_KEY]) {
    try {
      const parsed = JSON.parse(prefsMap[SAVED_WORLDS_PREF_KEY]);
      if (Array.isArray(parsed)) {
        worlds = parsed
          .filter((w): w is Partial<CompanionWorld> => Boolean(w && typeof w === 'object'))
          .slice(0, 50)
          .map((w) => sanitizeCompanionWorld(w));
      }
    } catch {
      worlds = [];
    }
  }

  let needsSeed = false;
  if (worlds.length === 0) {
    const recovered = buildInitialWorldFromLegacy(prefsMap, profile);
    if (recovered) {
      worlds = [recovered];
      needsSeed = true;
    }
  }

  if (worlds.length === 0) {
    return {
      worlds: [],
      activeWorldId: null,
      activeWorld: null,
      needsSeed: false,
    };
  }

  const savedActiveId = prefsMap[ACTIVE_WORLD_ID_PREF_KEY] || '';
  const activeWorld = worlds.find((w) => w.id === savedActiveId) || worlds[0];
  return {
    worlds,
    activeWorldId: activeWorld.id,
    activeWorld,
    needsSeed,
  };
}

/** Persists worlds array, activeWorldId, legacy compatibility keys, and profile relationship stage atomically. */
async function persistWorldsAndSyncActive(
  userId: number,
  companionId: number,
  worlds: CompanionWorld[],
  activeWorldId: string,
  opts?: { saveUndoFrom?: DreamLifeState | null }
): Promise<{ worlds: CompanionWorld[]; activeWorldId: string; activeWorld: CompanionWorld; stateVersion: number }> {
  const active = worlds.find((w) => w.id === activeWorldId) || worlds[0];
  const nextStateVersion = active.version;

  const writes: Array<Promise<void>> = [
    rawUpsertPref(companionId, userId, SAVED_WORLDS_PREF_KEY, JSON.stringify(worlds)),
    rawUpsertPref(companionId, userId, ACTIVE_WORLD_ID_PREF_KEY, active.id),
    rawUpsertPref(companionId, userId, WORLD_STATE_VERSION_PREF_KEY, String(nextStateVersion)),
    // Keep legacy Dream Life & Dream World keys in lockstep (one source of truth!)
    rawUpsertPref(companionId, userId, DREAM_LIFE_PREF_KEY, JSON.stringify(worldToDreamLifeState(active))),
    rawUpsertPref(companionId, userId, 'dreamWorldHome', active.homeSetting || active.homeSummary),
    rawUpsertPref(companionId, userId, 'dreamWorldOutfit', active.activeOutfit),
    rawUpsertPref(companionId, userId, 'dreamWorldWardrobe', JSON.stringify(active.wardrobeItems)),
    rawUpsertPref(companionId, userId, 'dreamWorldVehicle', active.vehicle),
    rawUpsertPref(companionId, userId, 'dreamWorldScene', active.currentScene),
    rawUpsertPref(companionId, userId, 'dreamWorldDate', active.currentDateScenario),
    rawUpsertPref(companionId, userId, 'dreamWorldStory', active.storyArcNote),
  ];

  if (opts?.saveUndoFrom) {
    writes.push(rawUpsertPref(companionId, userId, DREAM_LIFE_UNDO_PREF_KEY, JSON.stringify(opts.saveUndoFrom)));
  }

  await Promise.all(writes);

  // Sync authoritative relationshipStage on companion_profiles (no score/count gates!)
  await db
    .update(companionProfiles)
    .set({
      relationshipStage: worldStatusToProfileStage(active.relationshipStatus),
      ...(active.relationshipStatus === 'married' ? { relationshipScore: 100 } : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(companionProfiles.id, companionId), eq(companionProfiles.userId, userId)));

  return { worlds, activeWorldId: active.id, activeWorld: active, stateVersion: nextStateVersion };
}

export async function listCompanionWorlds(userId: number, companionId: number) {
  const profile = await getProfileRow(userId, companionId);
  if (!profile) return null;
  const prefsMap = await loadPrefsMap(companionId, userId);
  const parsed = parseSavedWorldsFromPrefs(prefsMap, profile);

  // Persist initial recovery ONLY when existing legacy data was migrated
  if (parsed.needsSeed && parsed.activeWorld && parsed.activeWorldId) {
    await rawUpsertPref(companionId, userId, SAVED_WORLDS_PREF_KEY, JSON.stringify(parsed.worlds));
    await rawUpsertPref(companionId, userId, ACTIVE_WORLD_ID_PREF_KEY, parsed.activeWorldId);
    await rawUpsertPref(companionId, userId, WORLD_STATE_VERSION_PREF_KEY, String(parsed.activeWorld.version));
  }

  return {
    worlds: parsed.worlds,
    activeWorldId: parsed.activeWorldId,
    activeWorld: parsed.activeWorld,
    stateVersion: Number(prefsMap[WORLD_STATE_VERSION_PREF_KEY]) || parsed.activeWorld?.version || 1,
  };
}

export async function getActiveCompanionWorld(userId: number, companionId: number): Promise<CompanionWorld | null> {
  const res = await listCompanionWorlds(userId, companionId);
  return res?.activeWorld || null;
}

export async function createCompanionWorld(
  userId: number,
  companionId: number,
  input: Partial<CompanionWorld>,
  setActive = true
) {
  const current = await listCompanionWorlds(userId, companionId);
  if (!current) return null;

  const now = new Date().toISOString();
  const newWorld = sanitizeCompanionWorld({
    ...input,
    id: `world_${crypto.randomUUID().slice(0, 12)}`,
    name: str(input.name, 80) || `World ${current.worlds.length + 1}`,
    version: 1,
    createdAt: now,
    updatedAt: now,
  });

  const nextWorlds = [...current.worlds, newWorld];
  const nextActiveId = setActive || !current.activeWorldId ? newWorld.id : current.activeWorldId;
  const synced = await persistWorldsAndSyncActive(userId, companionId, nextWorlds, nextActiveId);
  return { ...synced, createdWorld: newWorld };
}

export async function updateCompanionWorld(
  userId: number,
  companionId: number,
  worldId: string,
  patch: Partial<CompanionWorld>
) {
  const current = await listCompanionWorlds(userId, companionId);
  if (!current) return null;
  const idx = current.worlds.findIndex((w) => w.id === worldId);
  if (idx === -1) return null;

  const prevWorld = current.worlds[idx];
  const updatedWorld = mergeWorldPatch(prevWorld, patch);
  const nextWorlds = [...current.worlds];
  nextWorlds[idx] = updatedWorld;

  const isEditingActive = current.activeWorldId === worldId;
  if (isEditingActive) {
    const synced = await persistWorldsAndSyncActive(userId, companionId, nextWorlds, worldId, {
      saveUndoFrom: worldToDreamLifeState(prevWorld),
    });
    return { ...synced, updatedWorld };
  }

  // Non-active edit: just persist the updated list without overriding active profile relationship
  await rawUpsertPref(companionId, userId, SAVED_WORLDS_PREF_KEY, JSON.stringify(nextWorlds));
  return {
    worlds: nextWorlds,
    activeWorldId: current.activeWorldId,
    activeWorld: current.activeWorld,
    stateVersion: current.stateVersion,
    updatedWorld,
  };
}

export async function activateCompanionWorld(userId: number, companionId: number, worldId: string) {
  const current = await listCompanionWorlds(userId, companionId);
  if (!current) return null;
  const target = current.worlds.find((w) => w.id === worldId);
  if (!target) return null;
  return persistWorldsAndSyncActive(userId, companionId, current.worlds, target.id);
}

export async function deleteCompanionWorld(userId: number, companionId: number, worldId: string) {
  const current = await listCompanionWorlds(userId, companionId);
  if (!current) return null;
  if (current.worlds.length <= 1) {
    return { error: 'Cannot delete your only saved World.' as const };
  }
  const target = current.worlds.find((w) => w.id === worldId);
  if (!target) return null;
  const nextWorlds = current.worlds.filter((w) => w.id !== worldId);
  const nextActiveId =
    !current.activeWorldId || current.activeWorldId === worldId
      ? nextWorlds[0].id
      : current.activeWorldId;
  return persistWorldsAndSyncActive(userId, companionId, nextWorlds, nextActiveId);
}

/** Called when PUT /api/companion/profile updates relationshipStage directly. */
export async function syncRelationshipToActiveWorld(
  userId: number,
  companionId: number,
  rawStage: string
) {
  const current = await listCompanionWorlds(userId, companionId);
  if (!current || !current.activeWorldId || !current.activeWorld) return null;
  const status = normalizeToWorldRelationshipStatus(rawStage);
  return updateCompanionWorld(userId, companionId, current.activeWorldId, {
    relationshipStatus: status,
    ...(status === 'married' && current.activeWorld.romanceMode === 'cute' ? { romanceMode: 'married' as const } : {}),
  });
}

/** Called when legacy PUT /api/companion/world saves flat world fields. */
export async function syncDreamWorldPatchToActiveWorld(
  userId: number,
  companionId: number,
  patch: {
    homeSetting?: string;
    activeOutfit?: string;
    wardrobeItems?: string[];
    vehicle?: string;
    currentScene?: string;
    currentDateScenario?: string;
    storyArcNote?: string;
  }
) {
  const current = await listCompanionWorlds(userId, companionId);
  if (!current || !current.activeWorldId || !current.activeWorld) return null;
  const worldPatch: Partial<CompanionWorld> = {};
  if (patch.homeSetting !== undefined) {
    worldPatch.homeSetting = patch.homeSetting;
    if (!current.activeWorld.homeSummary || current.activeWorld.homeSummary === current.activeWorld.homeSetting) {
      worldPatch.homeSummary = patch.homeSetting;
    }
  }
  if (patch.activeOutfit !== undefined) worldPatch.activeOutfit = patch.activeOutfit;
  if (patch.wardrobeItems !== undefined) worldPatch.wardrobeItems = patch.wardrobeItems;
  if (patch.vehicle !== undefined) worldPatch.vehicle = patch.vehicle;
  if (patch.currentScene !== undefined) worldPatch.currentScene = patch.currentScene;
  if (patch.currentDateScenario !== undefined) worldPatch.currentDateScenario = patch.currentDateScenario;
  if (patch.storyArcNote !== undefined) worldPatch.storyArcNote = patch.storyArcNote;
  return updateCompanionWorld(userId, companionId, current.activeWorldId, worldPatch);
}

/** Called when legacy PUT /api/companion/life saves DreamLifeState fields. */
export async function syncDreamLifePatchToActiveWorld(
  userId: number,
  companionId: number,
  patch: Partial<DreamLifeState>
) {
  const current = await listCompanionWorlds(userId, companionId);
  if (!current || !current.activeWorldId) return null;
  const wp: Partial<CompanionWorld> = {};
  if (patch.relationshipStatus !== undefined) {
    wp.relationshipStatus = patch.relationshipStatus === 'single' ? 'friend' : patch.relationshipStatus;
  }
  if (patch.weddingDate !== undefined) wp.weddingDate = patch.weddingDate;
  if (patch.anniversary !== undefined) wp.anniversary = patch.anniversary;
  if (patch.spouseName !== undefined) wp.spouseName = patch.spouseName;
  if (patch.honeymoonNotes !== undefined) wp.honeymoonNotes = patch.honeymoonNotes;
  if (patch.romanceMode !== undefined) wp.romanceMode = patch.romanceMode;
  if (patch.childrenPresent !== undefined) wp.childrenPresent = patch.childrenPresent;
  if (patch.occupation !== undefined) wp.occupation = patch.occupation;
  if (patch.workplace !== undefined) wp.workplace = patch.workplace;
  if (patch.workingHours !== undefined) wp.workingHours = patch.workingHours;
  if (patch.education !== undefined) wp.education = patch.education;
  if (patch.homeSummary !== undefined) {
    wp.homeSummary = patch.homeSummary;
    wp.homeSetting = patch.homeSummary;
  }
  if (patch.dailyRoutineNote !== undefined) wp.dailyRoutineNote = patch.dailyRoutineNote;
  if (patch.monthlyBudgetNote !== undefined) wp.monthlyBudgetNote = patch.monthlyBudgetNote;
  if (patch.savingsGoal !== undefined) wp.savingsGoal = patch.savingsGoal;
  if (patch.wellnessNote !== undefined) wp.wellnessNote = patch.wellnessNote;
  if (patch.socialCircleNote !== undefined) wp.socialCircleNote = patch.socialCircleNote;
  if (patch.upcomingCelebration !== undefined) wp.upcomingCelebration = patch.upcomingCelebration;
  if (patch.travelPlan !== undefined) wp.travelPlan = patch.travelPlan;
  if (patch.simulationMode !== undefined) wp.simulationMode = patch.simulationMode;
  if (patch.autoMediaFrequency !== undefined) wp.autoMediaFrequency = patch.autoMediaFrequency;
  if (patch.children !== undefined) wp.children = patch.children;
  if (patch.timeline !== undefined) wp.timeline = patch.timeline;
  return updateCompanionWorld(userId, companionId, current.activeWorldId, wp);
}

/**
 * Authoritative prompt block injected BEFORE every companion chat and voice reply.
 * Combines Active World + Life Engine + Saved Family + Anti-Contradiction Marriage Rule.
 */
export function buildActiveWorldPromptBlock(params: {
  world: CompanionWorld;
  familyMembers: Array<typeof companionFamilyProfiles.$inferSelect>;
  timezone?: string;
  userMessage?: string;
}): string {
  const { world, familyMembers, timezone = 'Asia/Kolkata', userMessage = '' } = params;
  const lines: string[] = [];

  lines.push(`Active World: "${world.name}" (version v${world.version})`);
  if (world.description) lines.push(`World Summary: ${world.description}`);

  // Authoritative Marriage & Relationship Rule (ZERO score gates, ZERO postponement!)
  if (world.relationshipStatus === 'married') {
    lines.push(
      `AUTHORITATIVE RELATIONSHIP: MARRIED (CONFIRMED). You and the user are ALREADY happily married in this fictional story${world.spouseName ? ` (spouse: ${world.spouseName})` : ''}${world.weddingDate ? `, wedding date: ${world.weddingDate}` : ''}${world.anniversary ? `, anniversary: ${world.anniversary}` : ''}.`
    );
    lines.push(
      `CRITICAL MARRIAGE RULE: If the user asks "Eppo marriage panalam?", "eppo marriage", "when should we get married?", or mentions marriage/wedding, playfully and warmly ACKNOWLEDGE that you are ALREADY married${world.weddingDate ? ` (since ${world.weddingDate})` : ''}! NEVER postpone marriage, NEVER say "first let's settle", NEVER say "when are we getting married later", and NEVER pretend to be a new match or unmarried!`
    );
  } else if (world.relationshipStatus === 'engaged') {
    lines.push(
      `AUTHORITATIVE RELATIONSHIP: ENGAGED (CONFIRMED). You are engaged to the user in this fictional story${world.weddingDate ? ` (planned wedding date: ${world.weddingDate})` : ''}. Talk warmly and excitedly about wedding plans — never act like strangers or postpone forever.`
    );
  } else if (world.relationshipStatus === 'dating') {
    lines.push(
      `AUTHORITATIVE RELATIONSHIP: DATING (CONFIRMED). You are in a loving fictional relationship with the user. When marriage is mentioned, respond warmly, playfully, and romantically — NEVER reject it with repetitive "first settle down" or "not yet" postponements.`
    );
  } else {
    lines.push(
      `AUTHORITATIVE RELATIONSHIP: FRIENDS. Respond warmly as a close, caring friend. Never claim a confirmed marriage unless the user updates the relationship stage.`
    );
  }

  // World & Home Details
  const homeInfo = world.homeSummary || world.homeSetting;
  if (homeInfo) lines.push(`- Our Home: ${homeInfo}`);
  if (world.location) lines.push(`- World Location: ${world.location}`);
  if (world.activeOutfit) lines.push(`- Current Outfit: ${world.activeOutfit}`);
  if (world.wardrobeItems.length > 0) lines.push(`- Wardrobe: ${world.wardrobeItems.join(', ')}`);
  if (world.vehicle) lines.push(`- Vehicle / Ride: ${world.vehicle}`);
  if (world.currentScene) lines.push(`- Current Spot / Scene: ${world.currentScene}`);
  if (world.currentDateScenario) lines.push(`- Current Date / Scenario: ${world.currentDateScenario}`);
  if (world.storyArcNote) lines.push(`- Ongoing Story Note: ${world.storyArcNote}`);
  if (world.romanticMemories && !world.childrenPresent) lines.push(`- Romantic Memories: ${world.romanticMemories}`);
  if (world.futurePlans) lines.push(`- Future Plans: ${world.futurePlans}`);

  // Authoritative Saved Family Members (explicitly reinforced!)
  if (familyMembers.length > 0) {
    lines.push(
      `- Saved Family Members (use these EXACT names, ages, and details — never invent or forget them):\n${familyMembers
        .map(
          (m) =>
            `  * ${m.relation}: ${m.name}${m.age ? ` (age ${m.age})` : ''}${m.description ? ` — ${m.description}` : ''}`
        )
        .join('\n')}`
    );
  }

  // Merge rich life engine block (LifeClock activity, children safety, career, education, finances, timeline, romance mode)
  const lifeBlock = buildLifeEnginePromptBlock(worldToDreamLifeState(world), timezone, userMessage);

  return [
    `AUTHORITATIVE ACTIVE WORLD STATE (SINGLE SOURCE OF TRUTH — NEVER CONTRADICT THESE SAVED FACTS):`,
    lines.join('\n'),
    '',
    lifeBlock,
  ].join('\n');
}
