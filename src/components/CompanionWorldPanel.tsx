import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  Edit3,
  FolderOpen,
  Globe2,
  Heart,
  Home,
  Images,
  MapPin,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { CompanionGalleryItem, CompanionProfile, CompanionWorld, WorldRelationshipStatus } from '../types.ts';
import { usePrivateMediaUrl } from './CompanionMediaMessage.tsx';
import { CompanionOurPhotosPanel } from './CompanionOurPhotosPanel.tsx';

interface CompanionWorldPanelProps {
  companionName: string;
  worlds: CompanionWorld[];
  activeWorldId: string | null;
  onWorldsUpdated: (payload: {
    worlds: CompanionWorld[];
    activeWorldId: string;
    activeWorld: CompanionWorld;
    profile?: CompanionProfile;
  }) => void;
  onOpenOurLife: () => void;
  onOpenChat: () => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}

const REL_LABELS: Record<WorldRelationshipStatus, string> = {
  friend: 'Friends',
  dating: 'Dating',
  engaged: 'Engaged',
  married: 'Married',
};

const REL_BADGE: Record<WorldRelationshipStatus, string> = {
  friend: 'bg-[#123B50] text-[#00D9FF] border-[#235475]',
  dating: 'bg-[#302039] text-[#EC4899] border-[#EC4899]/40',
  engaged: 'bg-[#302039] text-[#F472B6] border-[#F472B6]/45',
  married: 'bg-[#EC4899]/20 text-[#F9A8D4] border-[#EC4899]/60',
};

interface WorldFormState {
  name: string;
  description: string;
  relationshipStatus: WorldRelationshipStatus;
  location: string;
  homeSummary: string;
  weddingDate: string;
  spouseName: string;
  occupation: string;
  education: string;
  currentScene: string;
  activeOutfit: string;
  storyArcNote: string;
}

function emptyForm(defaultName: string): WorldFormState {
  return {
    name: defaultName,
    description: '',
    relationshipStatus: 'dating',
    location: '',
    homeSummary: '',
    weddingDate: '',
    spouseName: '',
    occupation: '',
    education: '',
    currentScene: '',
    activeOutfit: '',
    storyArcNote: '',
  };
}

function worldToForm(w: CompanionWorld): WorldFormState {
  return {
    name: w.name,
    description: w.description || '',
    relationshipStatus: w.relationshipStatus,
    location: w.location || '',
    homeSummary: w.homeSummary || w.homeSetting || '',
    weddingDate: w.weddingDate || '',
    spouseName: w.spouseName || '',
    occupation: w.occupation || '',
    education: w.education || '',
    currentScene: w.currentScene || '',
    activeOutfit: w.activeOutfit || '',
    storyArcNote: w.storyArcNote || '',
  };
}

function WorldCoverThumb({ fileUrl, title }: { fileUrl: string | null; title: string }) {
  const { blobUrl } = usePrivateMediaUrl(fileUrl);
  if (!blobUrl) {
    return (
      <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-[#235475] bg-[#142C45] text-[#EC4899] sm:h-20 sm:w-20">
        <Images className="h-7 w-7" />
      </div>
    );
  }
  return (
    <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-[#EC4899]/50 bg-[#030B16] sm:h-20 sm:w-20">
      <img src={blobUrl} alt={title} className="h-full w-full object-contain" />
    </div>
  );
}

export function CompanionWorldPanel({
  companionName,
  worlds,
  activeWorldId,
  onWorldsUpdated,
  onOpenOurLife,
  onOpenChat,
  onToast,
}: CompanionWorldPanelProps) {
  const [editorMode, setEditorMode] = useState<'closed' | 'create' | 'edit'>('closed');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<WorldFormState>(() => emptyForm(''));
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [showOurPhotos, setShowOurPhotos] = useState(false);
  const [galleryItems, setGalleryItems] = useState<CompanionGalleryItem[]>([]);
  const [coverMediaId, setCoverMediaId] = useState<number | null>(null);

  const activeWorld = worlds.find((w) => w.id === activeWorldId) || worlds[0] || null;
  const coverPrefKey = activeWorld ? `world_cover_media_${activeWorld.id}` : null;

  const loadPhotoSummary = useCallback(async () => {
    try {
      const [gRes, pRes] = await Promise.all([
        authFetch('/api/companion/gallery'),
        authFetch('/api/companion/preferences'),
      ]);
      if (gRes.ok) {
        const gData = await gRes.json();
        if (Array.isArray(gData.items)) {
          setGalleryItems(
            (gData.items as CompanionGalleryItem[]).filter(
              (i) => i.mediaType === 'image' || i.mediaType === 'video'
            )
          );
        }
      }
      if (pRes.ok && coverPrefKey) {
        const pData = await pRes.json();
        const prefs = (pData.preferences || pData || {}) as Record<string, string>;
        const raw = Number(prefs[coverPrefKey]);
        setCoverMediaId(Number.isInteger(raw) && raw > 0 ? raw : null);
      }
    } catch {
      // Non-fatal: Our Photos summary stays empty until opened
    }
  }, [coverPrefKey]);

  useEffect(() => {
    void loadPhotoSummary();
  }, [loadPhotoSummary]);

  const handleSetCoverMediaId = useCallback(
    async (mediaId: number) => {
      setCoverMediaId(mediaId);
      if (!coverPrefKey) return;
      try {
        await authFetch('/api/companion/preferences', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ [coverPrefKey]: String(mediaId) }),
        });
      } catch {
        onToast('Could not save World cover preference.', 'error');
      }
    },
    [coverPrefKey, onToast]
  );

  const coverItem =
    galleryItems.find((i) => i.id === coverMediaId && i.mediaType === 'image') ||
    galleryItems.find((i) => i.mediaType === 'image') ||
    null;

  const openCreate = () => {
    setForm(emptyForm(`Our Story ${worlds.length + 1}`));
    setEditingId(null);
    setEditorMode('create');
  };

  const openEdit = (w: CompanionWorld) => {
    setForm(worldToForm(w));
    setEditingId(w.id);
    setEditorMode('edit');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      onToast('Enter a World name.', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description.trim(),
        relationshipStatus: form.relationshipStatus,
        location: form.location.trim(),
        homeSummary: form.homeSummary.trim(),
        homeSetting: form.homeSummary.trim(),
        weddingDate: form.weddingDate.trim(),
        spouseName: form.spouseName.trim(),
        occupation: form.occupation.trim(),
        education: form.education.trim(),
        currentScene: form.currentScene.trim(),
        activeOutfit: form.activeOutfit.trim(),
        storyArcNote: form.storyArcNote.trim(),
        setActive: true,
      };
      const isCreate = editorMode === 'create' || !editingId;
      const res = await authFetch(
        isCreate ? '/api/companion/worlds' : `/api/companion/worlds/${encodeURIComponent(editingId)}`,
        {
          method: isCreate ? 'POST' : 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.activeWorld) throw new Error(data.error || 'Could not save World.');
      onWorldsUpdated({
        worlds: data.worlds,
        activeWorldId: data.activeWorldId,
        activeWorld: data.activeWorld,
        profile: data.profile,
      });
      setEditorMode('closed');
      setEditingId(null);
      onToast(isCreate ? `Created & activated "${data.activeWorld.name}".` : `Saved "${form.name.trim()}".`);
      // Navigate automatically to the active World dashboard after save!
      onOpenOurLife();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleActivate = async (worldId: string, navigateToLife = false) => {
    setBusyId(worldId);
    try {
      const res = await authFetch(`/api/companion/worlds/${encodeURIComponent(worldId)}/activate`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok || !data.activeWorld) throw new Error(data.error || 'Could not activate World.');
      onWorldsUpdated({
        worlds: data.worlds,
        activeWorldId: data.activeWorldId,
        activeWorld: data.activeWorld,
        profile: data.profile,
      });
      onToast(`Active World: "${data.activeWorld.name}" (${REL_LABELS[data.activeWorld.relationshipStatus as WorldRelationshipStatus] || 'Synced'}).`);
      if (navigateToLife) onOpenOurLife();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Activation failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (worldId: string) => {
    setBusyId(worldId);
    try {
      const res = await authFetch(`/api/companion/worlds/${encodeURIComponent(worldId)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok || !data.activeWorld) throw new Error(data.error || 'Could not delete World.');
      onWorldsUpdated({
        worlds: data.worlds,
        activeWorldId: data.activeWorldId,
        activeWorld: data.activeWorld,
        profile: data.profile,
      });
      setConfirmDeleteId(null);
      onToast('World deleted.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  if (showOurPhotos) {
    return (
      <div className="h-full overflow-hidden pb-[calc(env(safe-area-inset-bottom,0px)+58px)] md:pb-0">
        <CompanionOurPhotosPanel
          activeWorld={activeWorld}
          coverMediaId={coverMediaId}
          onSetCoverMediaId={(id) => void handleSetCoverMediaId(id)}
          onBack={() => {
            setShowOurPhotos(false);
            void loadPhotoSummary();
          }}
          onToast={onToast}
        />
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto bg-[#030B16] px-3 pt-4 pb-24 text-[#F1F5F9] sm:px-6 sm:pt-6 md:pb-6">
      <div className="mx-auto max-w-4xl space-y-5">
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#235475] bg-[#0B192B] p-4 sm:p-5">
          <div>
            <div className="flex items-center gap-2">
              <Globe2 className="h-5 w-5 text-[#00D9FF]" />
              <h2 className="font-display text-lg font-semibold text-[#F1F5F9]">
                {companionName ? `${companionName}'s World` : 'My World'}
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-[#94A3B8]">
              Create, save, switch &amp; edit persistent story worlds for {companionName || 'your companion'}. Your active World powers every chat and life milestone.
            </p>
          </div>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#00D9FF] to-[#EC4899] px-4 py-2 text-xs font-semibold text-[#030B16] shadow-lg transition-opacity hover:opacity-90"
          >
            <Plus className="h-4 w-4" />
            <span>Create World</span>
          </button>
        </div>

        {/* Active World Banner */}
        {activeWorld && (
          <div className="rounded-2xl border border-[#00D9FF]/45 bg-[#10243A] p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-md border border-[#39F5A6]/40 bg-[#39F5A6]/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#39F5A6]">
                    <CheckCircle2 className="h-3 w-3" />
                    Active World
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${REL_BADGE[activeWorld.relationshipStatus]}`}
                  >
                    <Heart className="h-2.5 w-2.5 fill-current" />
                    {REL_LABELS[activeWorld.relationshipStatus]}
                  </span>
                  <span className="text-[10px] text-[#94A3B8]">v{activeWorld.version}</span>
                </div>
                <h3 className="truncate font-display text-base font-semibold text-[#F1F5F9]">
                  {activeWorld.name}
                </h3>
                {activeWorld.description && (
                  <p className="text-xs text-[#94A3B8]">{activeWorld.description}</p>
                )}
                <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-[11px] text-[#94A3B8]">
                  {(activeWorld.homeSummary || activeWorld.homeSetting) && (
                    <span className="inline-flex items-center gap-1">
                      <Home className="h-3 w-3 text-[#00D9FF]" />
                      {activeWorld.homeSummary || activeWorld.homeSetting}
                    </span>
                  )}
                  {activeWorld.location && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3 w-3 text-[#EC4899]" />
                      {activeWorld.location}
                    </span>
                  )}
                  {activeWorld.weddingDate && (
                    <span className="inline-flex items-center gap-1">
                      <Sparkles className="h-3 w-3 text-[#EC4899]" />
                      Wedding: {activeWorld.weddingDate}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onOpenOurLife}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#00D9FF]/50 bg-[#123B50] px-3 py-1.5 text-xs font-medium text-[#00D9FF] hover:bg-[#00D9FF]/15"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>Open Our Life</span>
                </button>
                <button
                  type="button"
                  onClick={() => openEdit(activeWorld)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#235475] bg-[#142C45] px-3 py-1.5 text-xs font-medium text-[#F1F5F9] hover:border-[#00D9FF]/60"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  <span>Edit World</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenChat}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#EC4899] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                >
                  <span>Chat Now</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Clickable Our Photos Card */}
        <button
          type="button"
          onClick={() => setShowOurPhotos(true)}
          className="group flex w-full items-center gap-3.5 rounded-2xl border border-[#EC4899]/35 bg-gradient-to-r from-[#10243A] via-[#1B1D36] to-[#261B38] p-4 text-left transition-all hover:border-[#EC4899]/75 hover:shadow-[0_0_24px_rgba(236,72,153,0.18)] sm:p-5"
        >
          <WorldCoverThumb
            fileUrl={coverItem?.fileUrl || null}
            title={coverItem?.title || 'Our Photos'}
          />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-base font-semibold text-[#F1F5F9]">Our Photos</h3>
              <span className="rounded-full border border-[#EC4899]/40 bg-[#EC4899]/15 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#F9A8D4]">
                {galleryItems.length} {galleryItems.length === 1 ? 'item' : 'items'}
              </span>
            </div>
            <p className="text-xs text-[#94A3B8]">
              Wedding · Honeymoon · Romance · Family · Daily Life · Travel · Memories
            </p>
            <p className="text-[11px] text-[#00D9FF]">
              Upload photos, videos &amp; ZIP packs · Set World cover photo
            </p>
          </div>
          <ChevronRight className="h-5 w-5 shrink-0 text-[#94A3B8] transition-transform group-hover:translate-x-0.5 group-hover:text-[#F9A8D4]" />
        </button>

        {/* Saved Worlds List */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-[#F1F5F9]">
              Saved Worlds ({worlds.length})
            </h3>
            <span className="text-[11px] text-[#94A3B8]">Synced to PostgreSQL</span>
          </div>

          {worlds.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#235475] bg-[#0B192B]/60 px-5 py-8 text-center">
              <Globe2 className="mx-auto h-8 w-8 text-[#00D9FF]/60" />
              <p className="mt-2 text-sm font-medium text-[#F1F5F9]">No worlds yet</p>
              <p className="mt-1 text-xs text-[#94A3B8]">
                Create a story world for {companionName || 'your companion'} whenever you are ready.
              </p>
              <button
                type="button"
                onClick={openCreate}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#00D9FF] to-[#EC4899] px-4 py-2 text-xs font-semibold text-[#030B16]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Create World</span>
              </button>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {worlds.map((w) => {
                const isActive = w.id === activeWorld?.id;
                const isBusy = busyId === w.id;
              return (
                <article
                  key={w.id}
                  className={`flex flex-col justify-between rounded-2xl border p-4 transition-colors ${
                    isActive
                      ? 'border-[#39F5A6]/60 bg-[#10243A]'
                      : 'border-[#235475] bg-[#0B192B] hover:border-[#00D9FF]/50'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h4 className="truncate font-display text-sm font-semibold text-[#F1F5F9]">
                          {w.name}
                        </h4>
                        <p className="text-[10px] text-[#94A3B8]">
                          Updated {new Date(w.updatedAt).toLocaleDateString()} · v{w.version}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${REL_BADGE[w.relationshipStatus]}`}
                      >
                        {REL_LABELS[w.relationshipStatus]}
                      </span>
                    </div>

                    {w.description && (
                      <p className="line-clamp-2 text-xs text-[#94A3B8]">{w.description}</p>
                    )}

                    <div className="space-y-1 text-[11px] text-[#94A3B8]">
                      {(w.homeSummary || w.homeSetting) && (
                        <p className="truncate">Home: {w.homeSummary || w.homeSetting}</p>
                      )}
                      {w.occupation && <p className="truncate">Career: {w.occupation}</p>}
                      {w.location && <p className="truncate">Location: {w.location}</p>}
                      {w.children.length > 0 && (
                        <p className="truncate">Children: {w.children.map((c) => c.name).join(', ')}</p>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-[#235475]/70 pt-3">
                    {!isActive ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleActivate(w.id, false)}
                        className="rounded-lg border border-[#39F5A6]/50 bg-[#39F5A6]/10 px-2.5 py-1 text-[11px] font-semibold text-[#39F5A6] hover:bg-[#39F5A6]/20 disabled:opacity-50"
                      >
                        Set Active
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-[#39F5A6]/10 px-2 py-1 text-[11px] font-semibold text-[#39F5A6]">
                        <CheckCircle2 className="h-3 w-3" />
                        Active
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => (isActive ? onOpenOurLife() : handleActivate(w.id, true))}
                      className="rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1 text-[11px] font-medium text-[#00D9FF] hover:border-[#00D9FF]/60"
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(w)}
                      className="rounded-lg border border-[#235475] bg-[#142C45] px-2.5 py-1 text-[11px] font-medium text-[#F1F5F9] hover:border-[#00D9FF]/60"
                    >
                      Edit
                    </button>
                    {worlds.length > 1 && (
                      confirmDeleteId === w.id ? (
                        <div className="ml-auto flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDelete(w.id)}
                            className="rounded-lg bg-rose-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-rose-500"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-lg bg-[#142C45] px-2 py-1 text-[10px] text-[#94A3B8]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(w.id)}
                          aria-label={`Delete ${w.name}`}
                          className="ml-auto rounded-lg p-1.5 text-[#94A3B8] hover:bg-rose-500/15 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )
                    )}
                  </div>
                </article>
              );
            })}
          </div>
          )}
        </section>

        {/* Create / Edit World Modal */}
        {editorMode !== 'closed' && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-5">
            <form
              onSubmit={handleSave}
              className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[#235475] bg-[#0B192B] p-5 shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-[#235475] pb-3">
                <div>
                  <h3 className="font-display text-base font-semibold text-[#F1F5F9]">
                    {editorMode === 'create' ? 'Create New World' : 'Edit Saved World'}
                  </h3>
                  <p className="text-[11px] text-[#94A3B8]">
                    Saving automatically syncs Chat, Header, Settings, and Our Life.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditorMode('closed')}
                  className="rounded-lg p-1.5 text-[#94A3B8] hover:bg-[#142C45] hover:text-[#F1F5F9]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4 grid gap-3 text-xs sm:grid-cols-2">
                <label className="space-y-1 sm:col-span-2">
                  <span className="text-[#94A3B8]">World Name *</span>
                  <input
                    required
                    maxLength={80}
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="e.g. Our Story World"
                    className="w-full rounded-xl border border-[#235475] bg-[#142C45] px-3 py-2 text-[#F1F5F9] placeholder:text-[#94A3B8]/60 focus:border-[#00D9FF] focus:outline-none"
                  />
                </label>

                <label className="space-y-1 sm:col-span-2">
                  <span className="text-[#94A3B8]">Relationship Stage (Authoritative — No Locks)</span>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    {(['friend', 'dating', 'engaged', 'married'] as WorldRelationshipStatus[]).map((st) => {
                      const active = form.relationshipStatus === st;
                      return (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setForm({ ...form, relationshipStatus: st })}
                          className={`rounded-xl border px-2 py-2 text-xs font-semibold transition-colors ${
                            active
                              ? 'border-[#EC4899] bg-[#302039] text-[#F9A8D4]'
                              : 'border-[#235475] bg-[#142C45] text-[#94A3B8] hover:text-[#F1F5F9]'
                          }`}
                        >
                          {REL_LABELS[st]}
                        </button>
                      );
                    })}
                  </div>
                </label>

                <label className="space-y-1">
                  <span className="text-[#94A3B8]">Location</span>
                  <input
                    maxLength={120}
                    value={form.location}
                    onChange={(e) => setForm({ ...form, location: e.target.value })}
                    placeholder="Enter city or place"
                    className="w-full rounded-xl border border-[#235475] bg-[#142C45] px-3 py-2 text-[#F1F5F9] focus:border-[#00D9FF] focus:outline-none"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[#94A3B8]">Spouse / Partner Name</span>
                  <input
                    maxLength={60}
                    value={form.spouseName}
                    onChange={(e) => setForm({ ...form, spouseName: e.target.value })}
                    placeholder="Optional"
                    className="w-full rounded-xl border border-[#235475] bg-[#142C45] px-3 py-2 text-[#F1F5F9] focus:border-[#00D9FF] focus:outline-none"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[#94A3B8]">Wedding Date</span>
                  <input
                    type="date"
                    value={form.weddingDate}
                    onChange={(e) => setForm({ ...form, weddingDate: e.target.value })}
                    className="w-full rounded-xl border border-[#235475] bg-[#142C45] px-3 py-2 text-[#F1F5F9] focus:border-[#00D9FF] focus:outline-none"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[#94A3B8]">Career / Occupation</span>
                  <input
                    maxLength={120}
                    value={form.occupation}
                    onChange={(e) => setForm({ ...form, occupation: e.target.value })}
                    placeholder="e.g. Interior Designer"
                    className="w-full rounded-xl border border-[#235475] bg-[#142C45] px-3 py-2 text-[#F1F5F9] focus:border-[#00D9FF] focus:outline-none"
                  />
                </label>

                <label className="space-y-1 sm:col-span-2">
                  <span className="text-[#94A3B8]">Our Home</span>
                  <input
                    maxLength={300}
                    value={form.homeSummary}
                    onChange={(e) => setForm({ ...form, homeSummary: e.target.value })}
                    placeholder="e.g. Cozy sunlit terrace home with jasmine plants & fairy lights"
                    className="w-full rounded-xl border border-[#235475] bg-[#142C45] px-3 py-2 text-[#F1F5F9] focus:border-[#00D9FF] focus:outline-none"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[#94A3B8]">Education</span>
                  <input
                    maxLength={200}
                    value={form.education}
                    onChange={(e) => setForm({ ...form, education: e.target.value })}
                    placeholder="e.g. B.Arch"
                    className="w-full rounded-xl border border-[#235475] bg-[#142C45] px-3 py-2 text-[#F1F5F9] focus:border-[#00D9FF] focus:outline-none"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[#94A3B8]">Current Outfit</span>
                  <input
                    maxLength={160}
                    value={form.activeOutfit}
                    onChange={(e) => setForm({ ...form, activeOutfit: e.target.value })}
                    placeholder="e.g. Pastel pink kurti"
                    className="w-full rounded-xl border border-[#235475] bg-[#142C45] px-3 py-2 text-[#F1F5F9] focus:border-[#00D9FF] focus:outline-none"
                  />
                </label>

                <label className="space-y-1 sm:col-span-2">
                  <span className="text-[#94A3B8]">Short World Description</span>
                  <textarea
                    rows={2}
                    maxLength={300}
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    placeholder="Brief overview of your shared story world…"
                    className="w-full rounded-xl border border-[#235475] bg-[#142C45] px-3 py-2 text-[#F1F5F9] focus:border-[#00D9FF] focus:outline-none"
                  />
                </label>

                <label className="space-y-1 sm:col-span-2">
                  <span className="text-[#94A3B8]">Story Arc Note</span>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={form.storyArcNote}
                    onChange={(e) => setForm({ ...form, storyArcNote: e.target.value })}
                    placeholder="Ongoing story notes for the AI to remember…"
                    className="w-full rounded-xl border border-[#235475] bg-[#142C45] px-3 py-2 text-[#F1F5F9] focus:border-[#00D9FF] focus:outline-none"
                  />
                </label>
              </div>

              <div className="mt-5 flex items-center justify-end gap-2 border-t border-[#235475] pt-4">
                <button
                  type="button"
                  onClick={() => setEditorMode('closed')}
                  className="rounded-xl border border-[#235475] bg-[#142C45] px-4 py-2 text-xs font-medium text-[#94A3B8] hover:text-[#F1F5F9]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-gradient-to-r from-[#00D9FF] to-[#EC4899] px-5 py-2 text-xs font-semibold text-[#030B16] hover:opacity-90 disabled:opacity-50"
                >
                  {saving ? 'Saving…' : editorMode === 'create' ? 'Create & Open Dashboard' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
