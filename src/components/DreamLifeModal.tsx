import { useEffect, useState } from 'react';
import {
  Briefcase,
  Calendar,
  Heart,
  Home,
  Plus,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';

type LifeTab = 'romance' | 'children' | 'home_career' | 'finance_health' | 'timeline';
type RelationshipStatus = 'single' | 'dating' | 'engaged' | 'married';
type RomanceMode =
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
type SimulationMode = 'realtime' | 'accelerated' | 'manual' | 'paused';
type AutoMediaFrequency = 'off' | 'occasionally' | 'frequently' | 'major_events';
type EducationStage =
  | 'preschool'
  | 'lkg'
  | 'ukg'
  | 'primary'
  | 'middle'
  | 'high'
  | 'higher_secondary'
  | 'college'
  | 'career';

interface FictionalChild {
  id: string;
  name: string;
  gender: 'girl' | 'boy' | 'child';
  birthday: string;
  age: number;
  stage: EducationStage;
  schoolName: string;
  classSection: string;
  subjects: string;
  teacherNotes: string;
  goals: string;
}

interface TimelineEvent {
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

interface DreamLifeState {
  relationshipStatus: RelationshipStatus;
  weddingDate: string;
  anniversary: string;
  spouseName: string;
  honeymoonNotes: string;
  romanceMode: RomanceMode;
  childrenPresent: boolean;
  occupation: string;
  workplace: string;
  workingHours: string;
  education: string;
  homeSummary: string;
  dailyRoutineNote: string;
  monthlyBudgetNote: string;
  savingsGoal: string;
  wellnessNote: string;
  socialCircleNote: string;
  upcomingCelebration: string;
  travelPlan: string;
  simulationMode: SimulationMode;
  autoMediaFrequency: AutoMediaFrequency;
  children: FictionalChild[];
  timeline: TimelineEvent[];
}

interface DreamLifeModalProps {
  open: boolean;
  companionName: string;
  onClose: () => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}

const EMPTY_LIFE: DreamLifeState = {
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
};

const TABS: Array<{ id: LifeTab; label: string; icon: typeof Heart }> = [
  { id: 'romance', label: 'Marriage & Romance', icon: Heart },
  { id: 'children', label: 'Children & School', icon: Users },
  { id: 'home_career', label: 'Home & Career', icon: Briefcase },
  { id: 'finance_health', label: 'Finance & Health', icon: Wallet },
  { id: 'timeline', label: 'Timeline', icon: Calendar },
];

export function DreamLifeModal({ open, companionName, onClose, onToast }: DreamLifeModalProps) {
  const [tab, setTab] = useState<LifeTab>('romance');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [life, setLife] = useState<DreamLifeState>(EMPTY_LIFE);

  const [newChildName, setNewChildName] = useState('');
  const [newChildAge, setNewChildAge] = useState(6);
  const [newChildStage, setNewChildStage] = useState<EducationStage>('primary');
  const [newChildSchool, setNewChildSchool] = useState('');

  const [newEventTitle, setNewEventTitle] = useState('');
  const [newEventDate, setNewEventDate] = useState(new Date().toISOString().slice(0, 10));
  const [newEventCat, setNewEventCat] = useState<TimelineEvent['category']>('milestone');
  const [newEventDetails, setNewEventDetails] = useState('');

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    authFetch('/api/companion/life')
      .then(async (res) => {
        const data = (await res.json()) as {
          ok?: boolean;
          life?: DreamLifeState;
          canUndo?: boolean;
          error?: string;
        };
        if (!res.ok || !data.life) throw new Error(data.error || 'Could not load life state.');
        setLife(data.life);
        setCanUndo(Boolean(data.canUndo));
      })
      .catch((err) => onToast(err instanceof Error ? err.message : 'Load failed.', 'error'))
      .finally(() => setLoading(false));
  }, [open, onToast]);

  if (!open) return null;

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await authFetch('/api/companion/life', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(life),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        life?: DreamLifeState;
        canUndo?: boolean;
        error?: string;
      };
      if (!res.ok || !data.life) throw new Error(data.error || 'Could not save life state.');
      setLife(data.life);
      setCanUndo(Boolean(data.canUndo));
      onToast('Our Life saved & synchronized with chat.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleUndo = async () => {
    setSaving(true);
    try {
      const res = await authFetch('/api/companion/life/undo', { method: 'POST' });
      const data = (await res.json()) as {
        ok?: boolean;
        life?: DreamLifeState;
        canUndo?: boolean;
        error?: string;
      };
      if (!res.ok || !data.life) throw new Error(data.error || 'Nothing to undo.');
      setLife(data.life);
      setCanUndo(Boolean(data.canUndo));
      onToast('Reverted to previous life state.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Undo failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAddChild = () => {
    const clean = newChildName.trim();
    if (!clean) return;
    const child: FictionalChild = {
      id: `${Date.now().toString(36)}`,
      name: clean.slice(0, 60),
      gender: 'child',
      birthday: '',
      age: Math.min(35, Math.max(0, Number(newChildAge) || 5)),
      stage: newChildStage,
      schoolName: newChildSchool.trim().slice(0, 120),
      classSection: '',
      subjects: '',
      teacherNotes: '',
      goals: '',
    };
    setLife((prev) => ({ ...prev, children: [...prev.children, child] }));
    setNewChildName('');
    setNewChildSchool('');
  };

  const handleAddTimelineEvent = async () => {
    if (!newEventTitle.trim()) return;
    try {
      const res = await authFetch('/api/companion/life/timeline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: newEventDate,
          category: newEventCat,
          title: newEventTitle.trim(),
          details: newEventDetails.trim(),
        }),
      });
      const data = (await res.json()) as { ok?: boolean; life?: DreamLifeState; error?: string };
      if (!res.ok || !data.life) throw new Error(data.error || 'Could not add milestone.');
      setLife(data.life);
      setCanUndo(true);
      setNewEventTitle('');
      setNewEventDetails('');
      onToast('Milestone added to timeline.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Add failed.', 'error');
    }
  };

  const handleDeleteTimelineEvent = async (eventId: string) => {
    try {
      const res = await authFetch(`/api/companion/life/timeline/${encodeURIComponent(eventId)}`, {
        method: 'DELETE',
      });
      const data = (await res.json()) as { ok?: boolean; life?: DreamLifeState };
      if (res.ok && data.life) setLife(data.life);
    } catch {
      onToast('Could not remove milestone.', 'error');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-pink-500/30 bg-[var(--bg-surface)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-gradient-to-r from-pink-950/35 via-purple-950/25 to-transparent px-5 py-3.5">
          <div>
            <h2 className="font-display text-sm font-semibold text-pink-200">
              Our Life — {companionName}
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              Persistent fictional family, marriage, education, career &amp; timeline (Free-Only · ₹0 paid budget)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex shrink-0 gap-1 overflow-x-auto border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-4 py-2">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                tab === id
                  ? 'bg-gradient-to-r from-pink-600/40 to-purple-600/40 text-pink-100 ring-1 ring-pink-400/40'
                  : 'text-[var(--text-secondary)] hover:bg-white/5 hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 text-xs">
          {loading ? (
            <p className="py-10 text-center text-[var(--text-muted)]">Loading persistent life state…</p>
          ) : tab === 'romance' ? (
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-[var(--text-secondary)]">Relationship Status</span>
                  <select
                    value={life.relationshipStatus}
                    onChange={(e) => setLife({ ...life, relationshipStatus: e.target.value as RelationshipStatus })}
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-2 text-[var(--text-primary)]"
                  >
                    <option value="single">Single / Friends</option>
                    <option value="dating">Dating</option>
                    <option value="engaged">Engaged</option>
                    <option value="married">Married (Persistent)</option>
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-[var(--text-secondary)]">Romance Mode</span>
                  <select
                    value={life.romanceMode}
                    onChange={(e) => setLife({ ...life, romanceMode: e.target.value as RomanceMode })}
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-2 text-[var(--text-primary)]"
                  >
                    <option value="cute">Cute Romance</option>
                    <option value="deep">Deep Romance</option>
                    <option value="dark">Dark Romance (Consensual, Non-Explicit)</option>
                    <option value="passionate">Passionate Romance</option>
                    <option value="midnight">Midnight Romance</option>
                    <option value="bold">Bold Romance</option>
                    <option value="poetic">Poetic Romance</option>
                    <option value="shy">Shy Romance</option>
                    <option value="married">Married Romance</option>
                    <option value="honeymoon">Honeymoon Romance</option>
                  </select>
                </label>
              </div>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2.5">
                <div className="flex items-start gap-2">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                  <div>
                    <p className="font-medium text-amber-100">Children Present in Scene</p>
                    <p className="text-[10px] text-amber-200/80">
                      Automatically switches chat &amp; media selection strictly to wholesome family mode.
                    </p>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={life.childrenPresent}
                  onChange={(e) => setLife({ ...life, childrenPresent: e.target.checked })}
                  className="h-4 w-4 accent-amber-400"
                />
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="block space-y-1">
                  <span className="text-[var(--text-secondary)]">Wedding Date</span>
                  <input
                    type="date"
                    value={life.weddingDate}
                    onChange={(e) => setLife({ ...life, weddingDate: e.target.value })}
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[var(--text-secondary)]">Anniversary</span>
                  <input
                    value={life.anniversary}
                    onChange={(e) => setLife({ ...life, anniversary: e.target.value })}
                    placeholder="e.g. Oct 14"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[var(--text-secondary)]">Spouse Name</span>
                  <input
                    value={life.spouseName}
                    onChange={(e) => setLife({ ...life, spouseName: e.target.value })}
                    placeholder="e.g. Purusha / Name"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[var(--text-secondary)]">Honeymoon &amp; Marriage Memories</span>
                <textarea
                  rows={2}
                  maxLength={300}
                  value={life.honeymoonNotes}
                  onChange={(e) => setLife({ ...life, honeymoonNotes: e.target.value })}
                  placeholder="Optional fictional honeymoon destination & romantic milestones…"
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                />
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-[var(--text-secondary)]">Life Progression Mode</span>
                  <select
                    value={life.simulationMode}
                    onChange={(e) => setLife({ ...life, simulationMode: e.target.value as SimulationMode })}
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                  >
                    <option value="realtime">Real-Time</option>
                    <option value="accelerated">Accelerated</option>
                    <option value="manual">Manual Only</option>
                    <option value="paused">Paused</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[var(--text-secondary)]">Automatic Visual Frequency</span>
                  <select
                    value={life.autoMediaFrequency}
                    onChange={(e) => setLife({ ...life, autoMediaFrequency: e.target.value as AutoMediaFrequency })}
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                  >
                    <option value="off">Off</option>
                    <option value="occasionally">Occasionally</option>
                    <option value="frequently">Frequently</option>
                    <option value="major_events">Every Major Event</option>
                  </select>
                </label>
              </div>
            </div>
          ) : tab === 'children' ? (
            <div className="space-y-4">
              <div className="space-y-2">
                {life.children.length === 0 ? (
                  <p className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-4 text-center text-[var(--text-muted)]">
                    No fictional children added yet. All child profiles stay strictly age-appropriate and separate from adult romance.
                  </p>
                ) : (
                  life.children.map((child) => (
                    <div
                      key={child.id}
                      className="flex items-start justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3"
                    >
                      <div>
                        <p className="font-semibold text-[var(--text-primary)]">
                          {child.name} <span className="font-normal text-[var(--text-muted)]">· Age {child.age}</span>
                        </p>
                        <p className="mt-0.5 text-[11px] capitalize text-cyan-300">
                          {child.stage.replace(/_/g, ' ')}{child.schoolName ? ` · ${child.schoolName}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setLife((prev) => ({
                            ...prev,
                            children: prev.children.filter((c) => c.id !== child.id),
                          }))
                        }
                        className="rounded p-1 text-[var(--text-muted)] hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-3.5 space-y-2.5">
                <p className="font-semibold text-[var(--text-primary)]">Add Fictional Child / Education Profile</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    value={newChildName}
                    onChange={(e) => setNewChildName(e.target.value)}
                    placeholder="Child name"
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                  />
                  <input
                    type="number"
                    min={0}
                    max={35}
                    value={newChildAge}
                    onChange={(e) => setNewChildAge(Number(e.target.value))}
                    placeholder="Age"
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                  />
                  <select
                    value={newChildStage}
                    onChange={(e) => setNewChildStage(e.target.value as EducationStage)}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                  >
                    <option value="preschool">Preschool</option>
                    <option value="lkg">LKG</option>
                    <option value="ukg">UKG</option>
                    <option value="primary">Primary School</option>
                    <option value="middle">Middle School</option>
                    <option value="high">High School</option>
                    <option value="higher_secondary">Higher Secondary</option>
                    <option value="college">College</option>
                    <option value="career">Career</option>
                  </select>
                </div>
                <div className="flex gap-2">
                  <input
                    value={newChildSchool}
                    onChange={(e) => setNewChildSchool(e.target.value)}
                    placeholder="School / College name (optional)"
                    className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                  />
                  <button
                    type="button"
                    onClick={handleAddChild}
                    className="inline-flex items-center gap-1 rounded-lg bg-pink-600 px-3 py-1.5 font-medium text-white hover:opacity-90"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add
                  </button>
                </div>
              </div>
            </div>
          ) : tab === 'home_career' ? (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-[var(--text-secondary)]">Occupation</span>
                  <input
                    value={life.occupation}
                    onChange={(e) => setLife({ ...life, occupation: e.target.value })}
                    placeholder="e.g. Architect / Designer / Homemaker"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[var(--text-secondary)]">Workplace</span>
                  <input
                    value={life.workplace}
                    onChange={(e) => setLife({ ...life, workplace: e.target.value })}
                    placeholder="e.g. Design studio or home office"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                  />
                </label>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-[var(--text-secondary)]">Working Hours</span>
                  <input
                    value={life.workingHours}
                    onChange={(e) => setLife({ ...life, workingHours: e.target.value })}
                    placeholder="e.g. 9:30 AM – 6:00 PM"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[var(--text-secondary)]">Education</span>
                  <input
                    value={life.education}
                    onChange={(e) => setLife({ ...life, education: e.target.value })}
                    placeholder="e.g. B.Arch / B.Sc"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
                  <Home className="h-3.5 w-3.5" /> Fictional Home &amp; Rooms
                </span>
                <textarea
                  rows={2}
                  value={life.homeSummary}
                  onChange={(e) => setLife({ ...life, homeSummary: e.target.value })}
                  placeholder="Rooms, kitchen, terrace garden, vehicles, living arrangements…"
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[var(--text-secondary)]">Daily Routine &amp; Activities</span>
                <textarea
                  rows={2}
                  value={life.dailyRoutineNote}
                  onChange={(e) => setLife({ ...life, dailyRoutineNote: e.target.value })}
                  placeholder="Morning coffee, cooking, evening walk, weekend outings…"
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                />
              </label>
            </div>
          ) : tab === 'finance_health' ? (
            <div className="space-y-3">
              <p className="rounded-lg bg-cyan-500/10 px-3 py-2 text-[10px] text-cyan-200">
                Simulated fictional budget only — no real bank accounts or financial transactions are ever connected.
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-[var(--text-secondary)]">Monthly Household Budget</span>
                  <input
                    value={life.monthlyBudgetNote}
                    onChange={(e) => setLife({ ...life, monthlyBudgetNote: e.target.value })}
                    placeholder="e.g. Groceries, bills, outings plan"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[var(--text-secondary)]">Savings Goal</span>
                  <input
                    value={life.savingsGoal}
                    onChange={(e) => setLife({ ...life, savingsGoal: e.target.value })}
                    placeholder="e.g. Family vacation / kids school fund"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-[var(--text-secondary)]">Wellness &amp; Habits</span>
                <input
                  value={life.wellnessNote}
                  onChange={(e) => setLife({ ...life, wellnessNote: e.target.value })}
                  placeholder="e.g. Morning walk, yoga, good sleep"
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                />
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-[var(--text-secondary)]">Upcoming Celebration / Festival</span>
                  <input
                    value={life.upcomingCelebration}
                    onChange={(e) => setLife({ ...life, upcomingCelebration: e.target.value })}
                    placeholder="e.g. Pongal, Deepavali, Anniversary"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[var(--text-secondary)]">Travel Plan</span>
                  <input
                    value={life.travelPlan}
                    onChange={(e) => setLife({ ...life, travelPlan: e.target.value })}
                    placeholder="e.g. Ooty / Kodaikanal weekend trip"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                  />
                </label>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-3.5 space-y-2.5">
                <p className="font-semibold text-[var(--text-primary)]">Add Life Milestone</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    type="date"
                    value={newEventDate}
                    onChange={(e) => setNewEventDate(e.target.value)}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                  />
                  <select
                    value={newEventCat}
                    onChange={(e) => setNewEventCat(e.target.value as TimelineEvent['category'])}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 capitalize text-[var(--text-primary)]"
                  >
                    <option value="milestone">Milestone</option>
                    <option value="marriage">Marriage</option>
                    <option value="romance">Romance</option>
                    <option value="family">Family</option>
                    <option value="child">Child</option>
                    <option value="education">Education</option>
                    <option value="career">Career</option>
                    <option value="home">Home</option>
                    <option value="travel">Travel</option>
                    <option value="celebration">Celebration</option>
                  </select>
                  <input
                    value={newEventTitle}
                    onChange={(e) => setNewEventTitle(e.target.value)}
                    placeholder="Milestone title"
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                  />
                </div>
                <div className="flex gap-2">
                  <input
                    value={newEventDetails}
                    onChange={(e) => setNewEventDetails(e.target.value)}
                    placeholder="Details (optional)"
                    className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-input)] px-2.5 py-1.5 text-[var(--text-primary)]"
                  />
                  <button
                    type="button"
                    onClick={handleAddTimelineEvent}
                    className="rounded-lg bg-purple-600 px-3 py-1.5 font-medium text-white hover:opacity-90"
                  >
                    Add
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {life.timeline.length === 0 ? (
                  <p className="py-4 text-center text-[var(--text-muted)]">No timeline milestones recorded yet.</p>
                ) : (
                  [...life.timeline].reverse().map((ev) => (
                    <div
                      key={ev.id}
                      className="flex items-start justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-input)] p-3"
                    >
                      <div>
                        <p className="font-semibold text-[var(--text-primary)]">{ev.title}</p>
                        <p className="text-[10px] text-cyan-300">
                          {ev.date} · <span className="capitalize">{ev.category}</span>
                        </p>
                        {ev.details && <p className="mt-1 text-[11px] text-[var(--text-secondary)]">{ev.details}</p>}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteTimelineEvent(ev.id)}
                        className="rounded p-1 text-[var(--text-muted)] hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-5 py-3">
          <button
            type="button"
            disabled={!canUndo || saving}
            onClick={handleUndo}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-white/5 disabled:opacity-40"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Undo Last Change
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-white/5"
            >
              Close
            </button>
            <button
              type="button"
              disabled={saving || loading}
              onClick={handleSave}
              className="rounded-lg bg-gradient-to-r from-pink-600 to-purple-600 px-4 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save Our Life'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
