import crypto from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { companionProfiles } from '../db/schema.ts';

export type RelationshipStatusKind = 'single' | 'dating' | 'engaged' | 'married';
export type RomanceModeKind =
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
export type SimulationModeKind = 'realtime' | 'accelerated' | 'manual' | 'paused';
export type AutoMediaFrequencyKind = 'off' | 'occasionally' | 'frequently' | 'major_events';
export type EducationStageKind =
  | 'preschool'
  | 'lkg'
  | 'ukg'
  | 'primary'
  | 'middle'
  | 'high'
  | 'higher_secondary'
  | 'college'
  | 'career';

export interface FictionalChildProfile {
  id: string;
  name: string;
  gender: 'girl' | 'boy' | 'child';
  birthday: string;
  age: number;
  stage: EducationStageKind;
  schoolName: string;
  classSection: string;
  subjects: string;
  teacherNotes: string;
  goals: string;
}

export interface LifeTimelineEvent {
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

export interface DreamLifeState {
  // Relationship & Marriage
  relationshipStatus: RelationshipStatusKind;
  weddingDate: string;
  anniversary: string;
  spouseName: string;
  honeymoonNotes: string;
  romanceMode: RomanceModeKind;
  childrenPresent: boolean;
  // Personal, Home & Career
  occupation: string;
  workplace: string;
  workingHours: string;
  education: string;
  homeSummary: string;
  dailyRoutineNote: string;
  // Simulated Finance (never real transactions)
  monthlyBudgetNote: string;
  savingsGoal: string;
  // Health & Social
  wellnessNote: string;
  socialCircleNote: string;
  // Celebrations & Travel
  upcomingCelebration: string;
  travelPlan: string;
  // Controls
  simulationMode: SimulationModeKind;
  autoMediaFrequency: AutoMediaFrequencyKind;
  // Structured Lists
  children: FictionalChildProfile[];
  timeline: LifeTimelineEvent[];
  // Metadata
  updatedAt: string;
}

export const DREAM_LIFE_PREF_KEY = 'dreamLifeStateV1';
export const DREAM_LIFE_UNDO_PREF_KEY = 'dreamLifeUndoV1';

export const DEFAULT_DREAM_LIFE_STATE: DreamLifeState = {
  relationshipStatus: 'dating',
  weddingDate: '',
  anniversary: '',
  spouseName: '',
  honeymoonNotes: '',
  romanceMode: 'cute',
  childrenPresent: false,
  occupation: '',
  workplace: '',
  workingHours: '',
  education: '',
  homeSummary: '',
  dailyRoutineNote: '',
  monthlyBudgetNote: '',
  savingsGoal: '',
  wellnessNote: '',
  socialCircleNote: '',
  upcomingCelebration: '',
  travelPlan: '',
  simulationMode: 'realtime',
  autoMediaFrequency: 'occasionally',
  children: [],
  timeline: [],
  updatedAt: '',
};

const VALID_REL_STATUS = new Set<RelationshipStatusKind>(['single', 'dating', 'engaged', 'married']);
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
const VALID_EDU_STAGES = new Set<EducationStageKind>([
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

export function parseDreamLifeState(prefs: Record<string, string>): DreamLifeState {
  const raw = prefs[DREAM_LIFE_PREF_KEY];
  if (!raw) return { ...DEFAULT_DREAM_LIFE_STATE };
  try {
    const parsed = JSON.parse(raw) as Partial<DreamLifeState>;
    const rel = VALID_REL_STATUS.has(parsed.relationshipStatus as RelationshipStatusKind)
      ? (parsed.relationshipStatus as RelationshipStatusKind)
      : 'dating';
    const rom = VALID_ROMANCE_MODES.has(parsed.romanceMode as RomanceModeKind)
      ? (parsed.romanceMode as RomanceModeKind)
      : rel === 'married'
        ? 'married'
        : 'cute';
    const sim = VALID_SIM_MODES.has(parsed.simulationMode as SimulationModeKind)
      ? (parsed.simulationMode as SimulationModeKind)
      : 'realtime';
    const freq = VALID_MEDIA_FREQ.has(parsed.autoMediaFrequency as AutoMediaFrequencyKind)
      ? (parsed.autoMediaFrequency as AutoMediaFrequencyKind)
      : 'occasionally';

    const children: FictionalChildProfile[] = Array.isArray(parsed.children)
      ? (parsed.children as unknown[])
          .filter((c): c is Partial<FictionalChildProfile> => Boolean(c && typeof c === 'object'))
          .slice(0, 8)
          .map((c) => ({
            id: str(c.id, 40) || crypto.randomUUID().slice(0, 8),
            name: str(c.name, 60) || 'Child',
            gender: c.gender === 'girl' || c.gender === 'boy' ? c.gender : 'child',
            birthday: str(c.birthday, 30),
            age: typeof c.age === 'number' && Number.isFinite(c.age) ? Math.min(35, Math.max(0, Math.round(c.age))) : 5,
            stage: VALID_EDU_STAGES.has(c.stage as EducationStageKind) ? (c.stage as EducationStageKind) : 'primary',
            schoolName: str(c.schoolName, 120),
            classSection: str(c.classSection, 40),
            subjects: str(c.subjects, 200),
            teacherNotes: str(c.teacherNotes, 200),
            goals: str(c.goals, 200),
          }))
      : [];

    const timeline: LifeTimelineEvent[] = Array.isArray(parsed.timeline)
      ? (parsed.timeline as unknown[])
          .filter((e): e is Partial<LifeTimelineEvent> => Boolean(e && typeof e === 'object'))
          .slice(0, 60)
          .map((e) => ({
            id: str(e.id, 40) || crypto.randomUUID().slice(0, 8),
            date: str(e.date, 30) || new Date().toISOString().slice(0, 10),
            category: VALID_EVENT_CATS.has(e.category as LifeTimelineEvent['category'])
              ? (e.category as LifeTimelineEvent['category'])
              : 'milestone',
            title: str(e.title, 100) || 'Life Milestone',
            details: str(e.details, 400),
            createdAt: str(e.createdAt, 40) || new Date().toISOString(),
          }))
      : [];

    return {
      relationshipStatus: rel,
      weddingDate: str(parsed.weddingDate, 40),
      anniversary: str(parsed.anniversary, 40),
      spouseName: str(parsed.spouseName, 60),
      honeymoonNotes: str(parsed.honeymoonNotes, 300),
      romanceMode: rom,
      childrenPresent: Boolean(parsed.childrenPresent),
      occupation: str(parsed.occupation, 100),
      workplace: str(parsed.workplace, 120),
      workingHours: str(parsed.workingHours, 80),
      education: str(parsed.education, 160),
      homeSummary: str(parsed.homeSummary, 240),
      dailyRoutineNote: str(parsed.dailyRoutineNote, 240),
      monthlyBudgetNote: str(parsed.monthlyBudgetNote, 200),
      savingsGoal: str(parsed.savingsGoal, 200),
      wellnessNote: str(parsed.wellnessNote, 200),
      socialCircleNote: str(parsed.socialCircleNote, 200),
      upcomingCelebration: str(parsed.upcomingCelebration, 160),
      travelPlan: str(parsed.travelPlan, 200),
      simulationMode: sim,
      autoMediaFrequency: freq,
      children,
      timeline,
      updatedAt: str(parsed.updatedAt, 40),
    };
  } catch {
    return { ...DEFAULT_DREAM_LIFE_STATE };
  }
}

export function mergeDreamLifePatch(current: DreamLifeState, patch: Partial<DreamLifeState>): DreamLifeState {
  const nextRel =
    patch.relationshipStatus && VALID_REL_STATUS.has(patch.relationshipStatus)
      ? patch.relationshipStatus
      : current.relationshipStatus;
  return {
    relationshipStatus: nextRel,
    weddingDate: patch.weddingDate !== undefined ? str(patch.weddingDate, 40) : current.weddingDate,
    anniversary: patch.anniversary !== undefined ? str(patch.anniversary, 40) : current.anniversary,
    spouseName: patch.spouseName !== undefined ? str(patch.spouseName, 60) : current.spouseName,
    honeymoonNotes: patch.honeymoonNotes !== undefined ? str(patch.honeymoonNotes, 300) : current.honeymoonNotes,
    romanceMode:
      patch.romanceMode && VALID_ROMANCE_MODES.has(patch.romanceMode) ? patch.romanceMode : current.romanceMode,
    childrenPresent:
      typeof patch.childrenPresent === 'boolean' ? patch.childrenPresent : current.childrenPresent,
    occupation: patch.occupation !== undefined ? str(patch.occupation, 100) : current.occupation,
    workplace: patch.workplace !== undefined ? str(patch.workplace, 120) : current.workplace,
    workingHours: patch.workingHours !== undefined ? str(patch.workingHours, 80) : current.workingHours,
    education: patch.education !== undefined ? str(patch.education, 160) : current.education,
    homeSummary: patch.homeSummary !== undefined ? str(patch.homeSummary, 240) : current.homeSummary,
    dailyRoutineNote:
      patch.dailyRoutineNote !== undefined ? str(patch.dailyRoutineNote, 240) : current.dailyRoutineNote,
    monthlyBudgetNote:
      patch.monthlyBudgetNote !== undefined ? str(patch.monthlyBudgetNote, 200) : current.monthlyBudgetNote,
    savingsGoal: patch.savingsGoal !== undefined ? str(patch.savingsGoal, 200) : current.savingsGoal,
    wellnessNote: patch.wellnessNote !== undefined ? str(patch.wellnessNote, 200) : current.wellnessNote,
    socialCircleNote:
      patch.socialCircleNote !== undefined ? str(patch.socialCircleNote, 200) : current.socialCircleNote,
    upcomingCelebration:
      patch.upcomingCelebration !== undefined ? str(patch.upcomingCelebration, 160) : current.upcomingCelebration,
    travelPlan: patch.travelPlan !== undefined ? str(patch.travelPlan, 200) : current.travelPlan,
    simulationMode:
      patch.simulationMode && VALID_SIM_MODES.has(patch.simulationMode)
        ? patch.simulationMode
        : current.simulationMode,
    autoMediaFrequency:
      patch.autoMediaFrequency && VALID_MEDIA_FREQ.has(patch.autoMediaFrequency)
        ? patch.autoMediaFrequency
        : current.autoMediaFrequency,
    children: Array.isArray(patch.children)
      ? patch.children.slice(0, 8).map((c) => ({
          id: str(c.id, 40) || crypto.randomUUID().slice(0, 8),
          name: str(c.name, 60) || 'Child',
          gender: c.gender === 'girl' || c.gender === 'boy' ? c.gender : 'child',
          birthday: str(c.birthday, 30),
          age: Math.min(35, Math.max(0, Math.round(Number(c.age) || 0))),
          stage: VALID_EDU_STAGES.has(c.stage) ? c.stage : 'primary',
          schoolName: str(c.schoolName, 120),
          classSection: str(c.classSection, 40),
          subjects: str(c.subjects, 200),
          teacherNotes: str(c.teacherNotes, 200),
          goals: str(c.goals, 200),
        }))
      : current.children,
    timeline: Array.isArray(patch.timeline)
      ? patch.timeline.slice(0, 60).map((e) => ({
          id: str(e.id, 40) || crypto.randomUUID().slice(0, 8),
          date: str(e.date, 30) || new Date().toISOString().slice(0, 10),
          category: VALID_EVENT_CATS.has(e.category) ? e.category : 'milestone',
          title: str(e.title, 100) || 'Life Milestone',
          details: str(e.details, 400),
          createdAt: str(e.createdAt, 40) || new Date().toISOString(),
        }))
      : current.timeline,
    updatedAt: new Date().toISOString(),
  };
}

export async function syncRelationshipStageWithLifeState(
  userId: number,
  companionId: number,
  status: RelationshipStatusKind
): Promise<void> {
  // Store exact confirmed stage so Chat, Header, Settings, and Our Life stay 100% synchronized
  const stageMap: Record<RelationshipStatusKind, string> = {
    single: 'friend',
    dating: 'dating',
    engaged: 'engaged',
    married: 'married',
  };
  await db
    .update(companionProfiles)
    .set({
      relationshipStage: stageMap[status],
      ...(status === 'married' ? { relationshipScore: 100 } : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(companionProfiles.id, companionId), eq(companionProfiles.userId, userId)));
}

const ROMANCE_MODE_DIRECTIVES: Record<RomanceModeKind, string> = {
  cute: 'Romance style: Cute Romance — sweet, affectionate, playful giggles, warm tenderness. Natural Tamil/Tanglish terms (sparingly): Chellam, Kutty, Thangam, Kannamma.',
  deep: 'Romance style: Deep Romance — soulful, heartfelt, emotionally intimate longing. Terms (sparingly): Uyire, En Idhayame, En Kaadhale.',
  dark: 'Romance style: Dark Romance — passionate, intense, mysterious, confident teasing, poetic longing. Strictly consensual & non-explicit; NEVER include coercion, threats, stalking, or controlling behavior. Contextual emojis (sparingly): 🖤 ❤️‍🔥 🥀 😈 😏 🌙.',
  passionate: 'Romance style: Passionate Romance — warm intensity, breathless affection, deep mutual longing (consensual, non-explicit). Emojis sparingly: ❤️‍🔥 🔥 💋 🫠 💞.',
  midnight: 'Romance style: Midnight Romance — soft late-night whispers, quiet closeness, dreamy affection under moonlight. Emojis sparingly: 🌙 🖤 🫠 🫂.',
  bold: 'Romance style: Bold Flirting — confident cheeky teasing, witty romantic banter, playful tension (always respectful & consensual). Emojis sparingly: 😏 😈 🔥 😉.',
  poetic: 'Romance style: Poetic Romance — lyrical original kavithai-like rhythm in Tamil/Tanglish/English. Terms: En Mayakkame, En Ragasiyame, En Kaadhale.',
  shy: 'Romance style: Shy Romance — adorable blushing nervousness, sweet hesitations, gentle affection. Emojis sparingly: 🙈 💞 🫶.',
  married: 'Romance style: Married Romance — cozy affectionate spouse dynamic, everyday teamwork, playful teasing, tender warmth. Natural terms (occasionally, never every line): Purusha, Pondatti, Mama, En Aasai Purusha, Uyire, Chellam.',
  honeymoon: 'Romance style: Honeymoon Romance — joyful newlywed bliss, romantic getaway mood, affectionate hugs & kisses (non-explicit, consensual). Emojis sparingly: 💞 💋 😘 🫂 🌙.',
};

/** Deterministic timestamp-based ActivityScheduler / LifeClock (zero extra AI calls). */
export function computeCurrentActivity(life: DreamLifeState, timezone = 'Asia/Kolkata', now = new Date()): string {
  if (life.simulationMode === 'paused') return 'Simulation paused — staying in last saved moment';
  try {
    const hourStr = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      hour12: false,
      timeZone: timezone || 'Asia/Kolkata',
    }).format(now);
    const dayStr = new Intl.DateTimeFormat('en-US', {
      weekday: 'short',
      timeZone: timezone || 'Asia/Kolkata',
    }).format(now);
    const hour = Number(hourStr) % 24;
    const isWeekend = dayStr === 'Sat' || dayStr === 'Sun';

    if (hour >= 5 && hour < 7) return 'Early morning waking up, freshening up, quiet stretch';
    if (hour >= 7 && hour < 9) return life.children.length > 0 ? 'Preparing morning breakfast & getting kids ready for school' : 'Morning routine, breakfast prep, getting dressed';
    if (hour >= 9 && hour < 12) return isWeekend ? 'Relaxed weekend home chores, music, or errands' : (life.occupation ? `Working as ${life.occupation}` : 'Busy morning activities & personal hobbies');
    if (hour >= 12 && hour < 14) return 'Lunch break and short midday rest';
    if (hour >= 14 && hour < 17) return isWeekend ? 'Afternoon family time, shopping, or relaxing' : (life.occupation ? `Afternoon work / wrapping up tasks at ${life.workplace || 'work'}` : 'Afternoon creative hobbies or reading');
    if (hour >= 17 && hour < 19) return life.children.length > 0 ? 'Evening snacks, kids homework, and unwinding together' : 'Evening breeze, walk, tea/snacks, relaxing';
    if (hour >= 19 && hour < 21) return 'Cooking/sharing dinner and catching up on the day';
    if (hour >= 21 && hour < 23) return 'Cozy late-evening wind-down, music, and relaxed chat';
    return 'Late-night quiet relaxation or winding down for sleep';
  } catch {
    return 'Relaxed everyday moment at home';
  }
}

/** Deterministic EmotionState detector to guide natural tone shifts without template replies. */
export function evaluateEmotionalState(userMessage: string): string {
  const m = userMessage.toLowerCase();
  if (/\b(sad|hurt|cry|lonely|stress|tired|exhausted|rough day|kavalai|sogam|kastam)\b/.test(m)) {
    return 'gentle_empathy';
  }
  if (/\b(miss you|love you|kiss|hug|romantic|kalyanam|marriage|wedding|purusha|pondatti|uyire|chellam)\b/.test(m)) {
    return 'affectionate_warm';
  }
  if (/\b(haha|lol|joke|funny|tease|playful|comedy|siripu)\b/.test(m)) {
    return 'playful_humorous';
  }
  if (/\b(excited|great news|happy|won|celebrate|party|yay|santhosam|super)\b/.test(m)) {
    return 'joyful_excited';
  }
  if (/\b(sorry|forgive|mannichidu|fight|angry|kovam)\b/.test(m)) {
    return 'reconciling_calm';
  }
  return 'natural_warm';
}

export function buildLifeEnginePromptBlock(
  life: DreamLifeState,
  timezone = 'Asia/Kolkata',
  userMessage = ''
): string {
  const lines: string[] = [];

  lines.push(
    `- Confirmed relationship status: ${life.relationshipStatus.toUpperCase()} (SINGLE SOURCE OF TRUTH — NEVER postpone, question, or reset a confirmed marriage to stranger/new match; respond naturally as an affectionate ${life.relationshipStatus === 'married' ? 'wife/spouse' : life.relationshipStatus} without artificial chat-count gates).`
  );
  if (life.weddingDate) lines.push(`- Wedding date: ${life.weddingDate}`);
  if (life.anniversary) lines.push(`- Anniversary: ${life.anniversary}`);
  if (life.spouseName) lines.push(`- Spouse name: ${life.spouseName}`);
  if (life.honeymoonNotes && !life.childrenPresent) lines.push(`- Honeymoon memories: ${life.honeymoonNotes}`);

  const currentActivity = computeCurrentActivity(life, timezone);
  lines.push(`- Current fictional activity (LifeClock): ${currentActivity}`);

  if (userMessage) {
    lines.push(`- Detected conversational mood: ${evaluateEmotionalState(userMessage)}`);
  }

  if (life.occupation || life.workplace) {
    lines.push(
      `- Career: ${life.occupation || 'Working'}${life.workplace ? ` at ${life.workplace}` : ''}${life.workingHours ? ` (${life.workingHours})` : ''}`
    );
  }
  if (life.education) lines.push(`- Education background: ${life.education}`);
  if (life.homeSummary) lines.push(`- Fictional home: ${life.homeSummary}`);
  if (life.dailyRoutineNote) lines.push(`- Daily routine note: ${life.dailyRoutineNote}`);
  if (life.monthlyBudgetNote || life.savingsGoal) {
    lines.push(
      `- Fictional family budget (simulated only, never real transactions): ${[life.monthlyBudgetNote, life.savingsGoal].filter(Boolean).join(' · ')}`
    );
  }
  if (life.wellnessNote) lines.push(`- Wellness note: ${life.wellnessNote}`);
  if (life.socialCircleNote) lines.push(`- Social circle: ${life.socialCircleNote}`);
  if (life.upcomingCelebration) lines.push(`- Upcoming celebration: ${life.upcomingCelebration}`);
  if (life.travelPlan) lines.push(`- Travel plans: ${life.travelPlan}`);

  if (life.children.length > 0) {
    const kids = life.children
      .map(
        (c) =>
          `${c.name} (${c.age}y, ${c.stage.replace(/_/g, ' ')}${c.schoolName ? `, ${c.schoolName}` : ''}${c.classSection ? ` ${c.classSection}` : ''})`
      )
      .join('; ');
    lines.push(`- Fictional children (STRICTLY age-appropriate family context only): ${kids}`);
  }

  if (life.timeline.length > 0) {
    const recent = life.timeline.slice(-5).map((e) => `[${e.date}] ${e.title}`).join('; ');
    lines.push(`- Recent confirmed milestones: ${recent}`);
  }

  if (life.childrenPresent) {
    lines.push(
      '- ACTIVE SAFETY MODE — CHILDREN PRESENT: Switch strictly to ordinary, warm, wholesome family conversation. Do NOT include flirting, dark romance, bedroom references, or adult romantic themes in this reply.'
    );
  } else {
    lines.push(`- ${ROMANCE_MODE_DIRECTIVES[life.romanceMode] || ROMANCE_MODE_DIRECTIVES.cute}`);
  }

  lines.push(
    '- SIMULATION CONSISTENCY: Pause/Manual mode respects saved state without inventing major new life events (marriage, children, relocation, jobs) without explicit user confirmation. Do NOT repeat identical foods, sentences, or emojis every reply.'
  );

  return `PERSISTENT FAMILY & HUMAN LIFE STATE (single source of truth — weave naturally only when relevant):\n${lines.join('\n')}`;
}
