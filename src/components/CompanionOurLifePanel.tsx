import { useEffect, useState } from 'react';
import {
  Baby,
  Briefcase,
  CalendarHeart,
  Clock,
  GraduationCap,
  Heart,
  Home,
  PartyPopper,
  Plane,
  Plus,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type {
  CompanionFamilyMember,
  CompanionProfile,
  CompanionWorld,
  CompanionWorldChild,
  CompanionWorldTimelineEvent,
  WorldRelationshipStatus,
} from '../types.ts';

interface CompanionOurLifePanelProps {
  companionName: string;
  activeWorld: CompanionWorld | null;
  familyMembers: CompanionFamilyMember[];
  onWorldSaved: (payload: {
    worlds: CompanionWorld[];
    activeWorldId: string;
    activeWorld: CompanionWorld;
    profile?: CompanionProfile;
  }) => void;
  onFamilyUpdated: (next: CompanionFamilyMember[]) => void;
  onOpenMyWorld: () => void;
  onOpenSettings: () => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}

const ROMANCE_MODES = [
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
] as const;

const REL_OPTIONS: Array<{ id: WorldRelationshipStatus; label: string }> = [
  { id: 'friend', label: 'Friends' },
  { id: 'dating', label: 'Dating' },
  { id: 'engaged', label: 'Engaged' },
  { id: 'married', label: 'Married' },
];

export function CompanionOurLifePanel({
  companionName,
  activeWorld,
  familyMembers,
  onWorldSaved,
  onFamilyUpdated,
  onOpenMyWorld,
  onOpenSettings,
  onToast,
}: CompanionOurLifePanelProps) {
  const [draft, setDraft] = useState<CompanionWorld | null>(activeWorld);
  const [saving, setSaving] = useState(false);

  // Add Family Member form
  const [famRelation, setFamRelation] = useState('sister');
  const [famName, setFamName] = useState('');
  const [famAge, setFamAge] = useState('');
  const [famDesc, setFamDesc] = useState('');
  const [addingFam, setAddingFam] = useState(false);

  // Add Child form
  const [childName, setChildName] = useState('');
  const [childAge, setChildAge] = useState('5');
  const [childStage, setChildStage] = useState<CompanionWorldChild['stage']>('primary');
  const [childSchool, setChildSchool] = useState('');

  // Add Timeline Event form
  const [evDate, setEvDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [evCategory, setEvCategory] = useState<CompanionWorldTimelineEvent['category']>('marriage');
  const [evTitle, setEvTitle] = useState('');
  const [evDetails, setEvDetails] = useState('');

  useEffect(() => {
    setDraft(activeWorld);
  }, [activeWorld?.id, activeWorld?.version]);

  if (!draft) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-[#030B16] p-6 text-center text-[#F1F5F9]">
        <p className="text-sm text-[#94A3B8]">No active World selected yet.</p>
        <button
          type="button"
          onClick={onOpenMyWorld}
          className="mt-3 rounded-xl bg-gradient-to-r from-[#00D9FF] to-[#EC4899] px-4 py-2 text-xs font-semibold text-[#030B16]"
        >
          Open My World
        </button>
      </div>
    );
  }

  const update = <K extends keyof CompanionWorld>(key: K, value: CompanionWorld[K]) => {
    setDraft((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const saveWorldChanges = async (override?: Partial<CompanionWorld>, successMsg = 'Our Life saved & synced to Chat.') => {
    setSaving(true);
    try {
      const merged = { ...draft, ...(override || {}) };
      const res = await authFetch(`/api/companion/worlds/${encodeURIComponent(draft.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: merged.name,
          description: merged.description,
          relationshipStatus: merged.relationshipStatus,
          weddingDate: merged.weddingDate,
          anniversary: merged.anniversary,
          spouseName: merged.spouseName,
          honeymoonNotes: merged.honeymoonNotes,
          romanceMode: merged.romanceMode,
          childrenPresent: merged.childrenPresent,
          homeSummary: merged.homeSummary,
          homeSetting: merged.homeSummary,
          location: merged.location,
          activeOutfit: merged.activeOutfit,
          wardrobeItems: merged.wardrobeItems,
          vehicle: merged.vehicle,
          currentScene: merged.currentScene,
          currentDateScenario: merged.currentDateScenario,
          storyArcNote: merged.storyArcNote,
          education: merged.education,
          occupation: merged.occupation,
          workplace: merged.workplace,
          workingHours: merged.workingHours,
          dailyRoutineNote: merged.dailyRoutineNote,
          monthlyBudgetNote: merged.monthlyBudgetNote,
          savingsGoal: merged.savingsGoal,
          romanticMemories: merged.romanticMemories,
          travelPlan: merged.travelPlan,
          upcomingCelebration: merged.upcomingCelebration,
          futurePlans: merged.futurePlans,
          wellnessNote: merged.wellnessNote,
          socialCircleNote: merged.socialCircleNote,
          simulationMode: merged.simulationMode,
          autoMediaFrequency: merged.autoMediaFrequency,
          children: merged.children,
          timeline: merged.timeline,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.activeWorld) throw new Error(data.error || 'Could not save Our Life.');
      setDraft(data.activeWorld);
      onWorldSaved({
        worlds: data.worlds,
        activeWorldId: data.activeWorldId,
        activeWorld: data.activeWorld,
        profile: data.profile,
      });
      onToast(successMsg);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAddFamily = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!famName.trim()) return;
    setAddingFam(true);
    try {
      const res = await authFetch('/api/companion/family', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          relation: famRelation,
          name: famName.trim(),
          age: famAge ? Number(famAge) : null,
          description: famDesc.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not add family member.');
      onFamilyUpdated(data.familyMembers || familyMembers);
      setFamName('');
      setFamAge('');
      setFamDesc('');
      onToast('Family member saved & synced to Chat.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save family member.', 'error');
    } finally {
      setAddingFam(false);
    }
  };

  const handleDeleteFamily = async (id: number) => {
    try {
      const res = await authFetch(`/api/companion/family/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not delete family member.');
      onFamilyUpdated(data.familyMembers || familyMembers.filter((m) => m.id !== id));
      onToast('Family member removed.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  const handleAddChild = async () => {
    if (!childName.trim()) return;
    const newChild: CompanionWorldChild = {
      id: `child_${Date.now().toString(36)}`,
      name: childName.trim(),
      gender: 'child',
      birthday: '',
      age: Math.max(0, Math.min(35, Number(childAge) || 5)),
      stage: childStage,
      schoolName: childSchool.trim(),
      classSection: '',
      subjects: '',
      teacherNotes: '',
      goals: '',
    };
    setChildName('');
    setChildSchool('');
    await saveWorldChanges({ children: [...draft.children, newChild] }, `Added ${newChild.name} to Our Children.`);
  };

  const handleRemoveChild = async (id: string) => {
    await saveWorldChanges({ children: draft.children.filter((c) => c.id !== id) }, 'Updated children list.');
  };

  const handleAddTimeline = async () => {
    if (!evTitle.trim()) return;
    const newEvent: CompanionWorldTimelineEvent = {
      id: `ev_${Date.now().toString(36)}`,
      date: evDate || new Date().toISOString().slice(0, 10),
      category: evCategory,
      title: evTitle.trim(),
      details: evDetails.trim(),
      createdAt: new Date().toISOString(),
    };
    setEvTitle('');
    setEvDetails('');
    await saveWorldChanges({ timeline: [...draft.timeline, newEvent] }, 'Added milestone to Life Timeline.');
  };

  const handleDeleteTimeline = async (id: string) => {
    await saveWorldChanges({ timeline: draft.timeline.filter((e) => e.id !== id) }, 'Removed timeline event.');
  };

  return (
    <div className="h-full overflow-y-auto bg-[#030B16] px-3 pt-4 pb-24 text-[#F1F5F9] sm:px-6 sm:pt-6 md:pb-6">
      <div className="mx-auto max-w-5xl space-y-4">
        {/* Sticky Top Summary */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#235475] bg-[#0B192B] p-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Heart className="h-4 w-4 fill-[#EC4899] text-[#EC4899]" />
              <h2 className="truncate font-display text-base font-semibold text-[#F1F5F9]">
                Our Life — {draft.name}
              </h2>
              <span className="rounded-md border border-[#39F5A6]/40 bg-[#39F5A6]/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-[#39F5A6]">
                {draft.relationshipStatus}
              </span>
              <span className="text-[10px] text-[#94A3B8]">v{draft.version}</span>
            </div>
            <p className="mt-0.5 text-xs text-[#94A3B8]">
              13 live sections synced directly with {companionName}&apos;s memory &amp; chat responses.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenMyWorld}
              className="rounded-xl border border-[#235475] bg-[#142C45] px-3 py-2 text-xs font-medium text-[#00D9FF] hover:border-[#00D9FF]/60"
            >
              Switch World
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void saveWorldChanges()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#00D9FF] to-[#EC4899] px-4 py-2 text-xs font-semibold text-[#030B16] hover:opacity-90 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? 'Saving…' : 'Save All'}</span>
            </button>
          </div>
        </div>

        {/* 13 Sections Grid */}
        <div className="grid gap-4 md:grid-cols-2">
          {/* 1. Our Marriage */}
          <section className="space-y-3 rounded-2xl border border-[#235475] bg-[#10243A] p-4">
            <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-[#EC4899]">
              <Heart className="h-4 w-4" />
              1. Our Marriage &amp; Relationship
            </h3>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {REL_OPTIONS.map((opt) => {
                const active = draft.relationshipStatus === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => update('relationshipStatus', opt.id)}
                    className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                      active
                        ? 'border-[#EC4899] bg-[#302039] text-[#F9A8D4]'
                        : 'border-[#235475] bg-[#142C45] text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-[#94A3B8]">Wedding Date</span>
                <input
                  type="date"
                  value={draft.weddingDate}
                  onChange={(e) => update('weddingDate', e.target.value)}
                  className="w-full rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-[#F1F5F9] focus:border-[#00D9FF] focus:outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#94A3B8]">Anniversary</span>
                <input
                  value={draft.anniversary}
                  onChange={(e) => update('anniversary', e.target.value)}
                  placeholder="e.g. Feb 14"
                  className="w-full rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-[#F1F5F9] focus:border-[#00D9FF] focus:outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#94A3B8]">Spouse Name</span>
                <input
                  value={draft.spouseName}
                  onChange={(e) => update('spouseName', e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-[#F1F5F9] focus:border-[#00D9FF] focus:outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#94A3B8]">Romance Mode</span>
                <select
                  value={draft.romanceMode}
                  onChange={(e) => update('romanceMode', e.target.value as CompanionWorld['romanceMode'])}
                  className="w-full rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 capitalize text-[#F1F5F9] focus:border-[#00D9FF] focus:outline-none"
                >
                  {ROMANCE_MODES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="block space-y-1 text-xs">
              <span className="text-[#94A3B8]">Honeymoon Notes</span>
              <input
                value={draft.honeymoonNotes}
                onChange={(e) => update('honeymoonNotes', e.target.value)}
                placeholder="e.g. Misty hills in Munnar with cozy evening tea"
                className="w-full rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-[#F1F5F9] focus:border-[#00D9FF] focus:outline-none"
              />
            </label>
          </section>

          {/* 2. Our Home */}
          <section className="space-y-3 rounded-2xl border border-[#235475] bg-[#10243A] p-4">
            <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-[#00D9FF]">
              <Home className="h-4 w-4" />
              2. Our Home
            </h3>
            <label className="block space-y-1 text-xs">
              <span className="text-[#94A3B8]">Home Description</span>
              <textarea
                rows={2}
                value={draft.homeSummary}
                onChange={(e) => update('homeSummary', e.target.value)}
                placeholder="e.g. Warm South Indian home with terrace garden & fairy lights"
                className="w-full rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-[#F1F5F9] focus:border-[#00D9FF] focus:outline-none"
              />
            </label>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="space-y-1">
                <span className="text-[#94A3B8]">Location / City</span>
                <input
                  value={draft.location}
                  onChange={(e) => update('location', e.target.value)}
                  className="w-full rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-[#F1F5F9] focus:border-[#00D9FF] focus:outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#94A3B8]">Vehicle / Ride</span>
                <input
                  value={draft.vehicle}
                  onChange={(e) => update('vehicle', e.target.value)}
                  placeholder="e.g. Blue SUV / Scooter"
                  className="w-full rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-[#F1F5F9] focus:border-[#00D9FF] focus:outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#94A3B8]">Current Outfit</span>
                <input
                  value={draft.activeOutfit}
                  onChange={(e) => update('activeOutfit', e.target.value)}
                  className="w-full rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-[#F1F5F9] focus:border-[#00D9FF] focus:outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#94A3B8]">Current Scene</span>
                <input
                  value={draft.currentScene}
                  onChange={(e) => update('currentScene', e.target.value)}
                  placeholder="e.g. Living room coffee"
                  className="w-full rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-[#F1F5F9] focus:border-[#00D9FF] focus:outline-none"
                />
              </label>
            </div>
          </section>

          {/* 3. Our Family (Connected to real companion_family_profiles DB) */}
          <section className="space-y-3 rounded-2xl border border-[#235475] bg-[#10243A] p-4 md:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-[#00D9FF]">
                <Users className="h-4 w-4" />
                3. Our Family ({familyMembers.length} saved)
              </h3>
              <button
                type="button"
                onClick={onOpenSettings}
                className="text-[11px] font-medium text-[#00D9FF] hover:underline"
              >
                Full Family Editor →
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {familyMembers.map((m) => (
                <div
                  key={m.id}
                  className="flex items-start justify-between gap-2 rounded-xl border border-[#235475] bg-[#0B192B] p-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold capitalize text-[#F1F5F9]">
                      {m.name} {m.age ? `(${m.age})` : ''}
                    </p>
                    <p className="text-[10px] uppercase tracking-wide text-[#00D9FF]">{m.relation}</p>
                    {m.description && <p className="mt-1 line-clamp-2 text-[11px] text-[#94A3B8]">{m.description}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteFamily(m.id)}
                    aria-label={`Remove ${m.name}`}
                    className="rounded p-1 text-[#94A3B8] hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
            <form onSubmit={handleAddFamily} className="grid gap-2 pt-1 text-xs sm:grid-cols-12">
              <select
                value={famRelation}
                onChange={(e) => setFamRelation(e.target.value)}
                className="rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-[#F1F5F9] sm:col-span-2"
              >
                <option value="mother">Mother</option>
                <option value="father">Father</option>
                <option value="brother">Brother</option>
                <option value="sister">Sister</option>
                <option value="grandparent">Grandparent</option>
                <option value="friend">Friend</option>
              </select>
              <input
                required
                value={famName}
                onChange={(e) => setFamName(e.target.value)}
                placeholder="Member name"
                className="rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-[#F1F5F9] sm:col-span-3"
              />
              <input
                type="number"
                min={1}
                max={110}
                value={famAge}
                onChange={(e) => setFamAge(e.target.value)}
                placeholder="Age"
                className="rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-[#F1F5F9] sm:col-span-2"
              />
              <input
                value={famDesc}
                onChange={(e) => setFamDesc(e.target.value)}
                placeholder="Notes about them"
                className="rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-[#F1F5F9] sm:col-span-3"
              />
              <button
                type="submit"
                disabled={addingFam}
                className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#123B50] border border-[#00D9FF]/40 px-3 py-1.5 font-semibold text-[#00D9FF] hover:bg-[#00D9FF]/15 sm:col-span-2"
              >
                <Plus className="h-3.5 w-3.5" />
                Add
              </button>
            </form>
          </section>

          {/* 4. Our Children */}
          <section className="space-y-3 rounded-2xl border border-[#235475] bg-[#10243A] p-4 md:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-[#39F5A6]">
                <Baby className="h-4 w-4" />
                4. Our Children ({draft.children.length})
              </h3>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#94A3B8]">
                <input
                  type="checkbox"
                  checked={draft.childrenPresent}
                  onChange={(e) => update('childrenPresent', e.target.checked)}
                  className="rounded border-[#235475] bg-[#142C45] text-[#39F5A6]"
                />
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#39F5A6]" />
                  Children Present (Family-Safe Chat Mode)
                </span>
              </label>
            </div>
            {draft.children.length > 0 && (
              <div className="grid gap-2 sm:grid-cols-2">
                {draft.children.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between rounded-xl border border-[#235475] bg-[#0B192B] px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-[#F1F5F9]">
                        {c.name} ({c.age}y · {c.stage.replace(/_/g, ' ')})
                      </p>
                      {c.schoolName && <p className="text-[11px] text-[#94A3B8]">{c.schoolName}</p>}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRemoveChild(c.id)}
                      className="rounded p-1 text-[#94A3B8] hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="grid gap-2 text-xs sm:grid-cols-12">
              <input
                value={childName}
                onChange={(e) => setChildName(e.target.value)}
                placeholder="Child's name"
                className="rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-[#F1F5F9] sm:col-span-3"
              />
              <input
                type="number"
                min={0}
                max={35}
                value={childAge}
                onChange={(e) => setChildAge(e.target.value)}
                placeholder="Age"
                className="rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-[#F1F5F9] sm:col-span-2"
              />
              <select
                value={childStage}
                onChange={(e) => setChildStage(e.target.value as CompanionWorldChild['stage'])}
                className="rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-[#F1F5F9] sm:col-span-2"
              >
                <option value="preschool">Preschool</option>
                <option value="lkg">LKG</option>
                <option value="ukg">UKG</option>
                <option value="primary">Primary</option>
                <option value="middle">Middle</option>
                <option value="high">High School</option>
                <option value="higher_secondary">Higher Sec</option>
                <option value="college">College</option>
              </select>
              <input
                value={childSchool}
                onChange={(e) => setChildSchool(e.target.value)}
                placeholder="School name"
                className="rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-[#F1F5F9] sm:col-span-3"
              />
              <button
                type="button"
                onClick={() => void handleAddChild()}
                className="rounded-lg border border-[#39F5A6]/40 bg-[#39F5A6]/10 px-3 py-1.5 font-semibold text-[#39F5A6] hover:bg-[#39F5A6]/20 sm:col-span-2"
              >
                Add Child
              </button>
            </div>
          </section>

          {/* 5. Education */}
          <section className="space-y-2 rounded-2xl border border-[#235475] bg-[#10243A] p-4">
            <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-[#00D9FF]">
              <GraduationCap className="h-4 w-4" />
              5. Education
            </h3>
            <textarea
              rows={2}
              value={draft.education}
              onChange={(e) => update('education', e.target.value)}
              placeholder="e.g. M.Des Interior Design, PSG College of Technology"
              className="w-full rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-xs text-[#F1F5F9] focus:border-[#00D9FF] focus:outline-none"
            />
          </section>

          {/* 6. Career */}
          <section className="space-y-2 rounded-2xl border border-[#235475] bg-[#10243A] p-4">
            <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-[#00D9FF]">
              <Briefcase className="h-4 w-4" />
              6. Career
            </h3>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <input
                value={draft.occupation}
                onChange={(e) => update('occupation', e.target.value)}
                placeholder="Role / Profession"
                className="rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-[#F1F5F9]"
              />
              <input
                value={draft.workplace}
                onChange={(e) => update('workplace', e.target.value)}
                placeholder="Workplace"
                className="rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-[#F1F5F9]"
              />
              <input
                value={draft.workingHours}
                onChange={(e) => update('workingHours', e.target.value)}
                placeholder="Hours (e.g. 9:30 AM – 6 PM)"
                className="col-span-2 rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-[#F1F5F9]"
              />
            </div>
          </section>

          {/* 7. Daily Activities */}
          <section className="space-y-2 rounded-2xl border border-[#235475] bg-[#10243A] p-4">
            <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-[#00D9FF]">
              <Clock className="h-4 w-4" />
              7. Daily Activities
            </h3>
            <textarea
              rows={2}
              value={draft.dailyRoutineNote}
              onChange={(e) => update('dailyRoutineNote', e.target.value)}
              placeholder="Morning coffee on terrace, work hours, evening walk & music"
              className="w-full rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-xs text-[#F1F5F9]"
            />
          </section>

          {/* 8. Household Finances (Simulated Only) */}
          <section className="space-y-2 rounded-2xl border border-[#235475] bg-[#10243A] p-4">
            <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-[#39F5A6]">
              <Wallet className="h-4 w-4" />
              8. Household Finances <span className="text-[10px] font-normal text-[#94A3B8]">(Simulated)</span>
            </h3>
            <div className="grid gap-2 text-xs">
              <input
                value={draft.monthlyBudgetNote}
                onChange={(e) => update('monthlyBudgetNote', e.target.value)}
                placeholder="Monthly budget plan note"
                className="rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-[#F1F5F9]"
              />
              <input
                value={draft.savingsGoal}
                onChange={(e) => update('savingsGoal', e.target.value)}
                placeholder="Savings goal (e.g. Dream house interior fund)"
                className="rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-[#F1F5F9]"
              />
            </div>
          </section>

          {/* 9. Romantic Memories */}
          <section className="space-y-2 rounded-2xl border border-[#235475] bg-[#302039]/60 p-4">
            <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-[#EC4899]">
              <Sparkles className="h-4 w-4" />
              9. Romantic Memories
            </h3>
            <textarea
              rows={2}
              value={draft.romanticMemories}
              onChange={(e) => update('romanticMemories', e.target.value)}
              placeholder="First rainy drive, midnight coffee on terrace, anniversary dinner…"
              className="w-full rounded-lg border border-[#EC4899]/35 bg-[#142C45] px-2.5 py-1.5 text-xs text-[#F1F5F9]"
            />
          </section>

          {/* 10. Travel */}
          <section className="space-y-2 rounded-2xl border border-[#235475] bg-[#10243A] p-4">
            <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-[#00D9FF]">
              <Plane className="h-4 w-4" />
              10. Travel
            </h3>
            <textarea
              rows={2}
              value={draft.travelPlan}
              onChange={(e) => update('travelPlan', e.target.value)}
              placeholder="Ooty weekend road trip, Kerala backwaters, Pondicherry cafe hopping…"
              className="w-full rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-xs text-[#F1F5F9]"
            />
          </section>

          {/* 11. Festivals */}
          <section className="space-y-2 rounded-2xl border border-[#235475] bg-[#10243A] p-4">
            <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-[#EC4899]">
              <PartyPopper className="h-4 w-4" />
              11. Festivals &amp; Celebrations
            </h3>
            <input
              value={draft.upcomingCelebration}
              onChange={(e) => update('upcomingCelebration', e.target.value)}
              placeholder="Pongal kolam & sweets, Diwali lights, Birthday dinner"
              className="w-full rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-xs text-[#F1F5F9]"
            />
          </section>

          {/* 12. Future Plans */}
          <section className="space-y-2 rounded-2xl border border-[#235475] bg-[#10243A] p-4">
            <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-[#00D9FF]">
              <CalendarHeart className="h-4 w-4" />
              12. Future Plans
            </h3>
            <textarea
              rows={2}
              value={draft.futurePlans}
              onChange={(e) => update('futurePlans', e.target.value)}
              placeholder="Building a sunlit studio room, adopting a puppy, annual hill trip…"
              className="w-full rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-xs text-[#F1F5F9]"
            />
          </section>

          {/* 13. Life Timeline */}
          <section className="space-y-3 rounded-2xl border border-[#235475] bg-[#10243A] p-4 md:col-span-2">
            <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-[#EC4899]">
              <CalendarHeart className="h-4 w-4" />
              13. Life Timeline ({draft.timeline.length} milestones)
            </h3>
            {draft.timeline.length > 0 && (
              <div className="space-y-2">
                {draft.timeline.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-start justify-between gap-2 rounded-xl border border-[#235475] bg-[#0B192B] px-3 py-2 text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[#F1F5F9]">{ev.title}</span>
                        <span className="rounded bg-[#123B50] px-1.5 py-0.5 text-[10px] uppercase text-[#00D9FF]">
                          {ev.category}
                        </span>
                        <span className="text-[10px] text-[#94A3B8]">{ev.date}</span>
                      </div>
                      {ev.details && <p className="mt-0.5 text-[11px] text-[#94A3B8]">{ev.details}</p>}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteTimeline(ev.id)}
                      className="rounded p-1 text-[#94A3B8] hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="grid gap-2 text-xs sm:grid-cols-12">
              <input
                type="date"
                value={evDate}
                onChange={(e) => setEvDate(e.target.value)}
                className="rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-[#F1F5F9] sm:col-span-2"
              />
              <select
                value={evCategory}
                onChange={(e) => setEvCategory(e.target.value as CompanionWorldTimelineEvent['category'])}
                className="rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 capitalize text-[#F1F5F9] sm:col-span-2"
              >
                <option value="marriage">Marriage</option>
                <option value="romance">Romance</option>
                <option value="family">Family</option>
                <option value="child">Child</option>
                <option value="education">Education</option>
                <option value="career">Career</option>
                <option value="home">Home</option>
                <option value="travel">Travel</option>
                <option value="celebration">Celebration</option>
                <option value="milestone">Milestone</option>
              </select>
              <input
                value={evTitle}
                onChange={(e) => setEvTitle(e.target.value)}
                placeholder="Milestone title"
                className="rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-[#F1F5F9] sm:col-span-3"
              />
              <input
                value={evDetails}
                onChange={(e) => setEvDetails(e.target.value)}
                placeholder="Short details"
                className="rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1.5 text-[#F1F5F9] sm:col-span-3"
              />
              <button
                type="button"
                onClick={() => void handleAddTimeline()}
                className="rounded-lg bg-[#EC4899] px-3 py-1.5 font-semibold text-white hover:opacity-90 sm:col-span-2"
              >
                Add Event
              </button>
            </div>
          </section>
        </div>

        <div className="flex justify-end pb-6">
          <button
            type="button"
            disabled={saving}
            onClick={() => void saveWorldChanges()}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#00D9FF] to-[#EC4899] px-5 py-2.5 text-xs font-semibold text-[#030B16] shadow-lg hover:opacity-90 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            <span>{saving ? 'Saving…' : 'Save Our Life'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
