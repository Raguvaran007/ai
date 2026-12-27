import { useEffect, useRef, useState } from 'react';
import { Check, ImagePlus, Loader2, Sparkles, UserPlus, Volume2, X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type {
  CompanionPersonalityMeta,
  CompanionProfile,
  CompanionVoiceMeta,
} from '../types.ts';

interface CreateCompanionModalProps {
  open: boolean;
  personalities: CompanionPersonalityMeta[];
  voices: CompanionVoiceMeta[];
  onClose: () => void;
  onCreated: (profile: CompanionProfile, companions: CompanionProfile[]) => void;
  onToast: (msg: string, kind?: 'info' | 'error') => void;
}

export function CreateCompanionModal({
  open,
  personalities,
  voices,
  onClose,
  onCreated,
  onToast,
}: CreateCompanionModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [companionName, setCompanionName] = useState('');
  const [ageInput, setAgeInput] = useState('');
  const [gender, setGender] = useState('');
  const [birthday, setBirthday] = useState('');
  const [hometown, setHometown] = useState('');
  const [nicknamePreference, setNicknamePreference] = useState('');
  const [personalityType, setPersonalityType] = useState('');
  const [hobbies, setHobbies] = useState('');
  const [relationshipStage, setRelationshipStage] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState('');
  const [voiceId, setVoiceId] = useState('');
  const [customInstructions, setCustomInstructions] = useState('');

  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Always start completely blank whenever opened
  useEffect(() => {
    if (!open) return;
    setCompanionName('');
    setAgeInput('');
    setGender('');
    setBirthday('');
    setHometown('');
    setNicknamePreference('');
    setPersonalityType('');
    setHobbies('');
    setRelationshipStage('');
    setPreferredLanguage('');
    setVoiceId('');
    setCustomInstructions('');
    setPhotoFile(null);
    setPhotoPreviewUrl((prev) => {
      if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
      return null;
    });
    setFormError(null);
  }, [open]);

  useEffect(() => {
    return () => {
      if (photoPreviewUrl && photoPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(photoPreviewUrl);
      }
    };
  }, [photoPreviewUrl]);

  if (!open) return null;

  const handlePhotoPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setFormError('Please select a PNG, JPEG, or WebP photo.');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setFormError('Photo must be smaller than 15 MB.');
      return;
    }
    const url = URL.createObjectURL(file);
    setPhotoFile(file);
    setPhotoPreviewUrl((prev) => {
      if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
      return url;
    });
    setFormError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = companionName.trim();
    if (!cleanName) {
      setFormError('Please enter a companion name.');
      return;
    }
    const trimmedAge = ageInput.trim();
    if (!/^\d+$/.test(trimmedAge)) {
      setFormError('Please enter a valid whole number age (18 or older).');
      return;
    }
    const parsedAge = Number(trimmedAge);
    if (parsedAge < 18 || parsedAge > 100) {
      setFormError('Companion age must be between 18 and 100.');
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      const payload: Record<string, unknown> = {
        companionName: cleanName,
        characterAge: parsedAge,
        gender: gender.trim(),
        birthday: birthday.trim(),
        hometown: hometown.trim(),
        nicknamePreference: nicknamePreference.trim(),
        hobbies: hobbies.trim(),
        relationshipStage: relationshipStage.trim(),
        personalityType: personalityType || 'custom',
        preferredLanguage: preferredLanguage || 'en',
        voiceId: voiceId || 'Kore',
        customInstructions: customInstructions.trim(),
      };

      const res = await authFetch('/api/companions', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.profile) {
        throw new Error(data.error || 'Could not create companion.');
      }

      let createdProfile = data.profile as CompanionProfile;
      let nextList = (Array.isArray(data.companions) ? data.companions : [createdProfile]) as CompanionProfile[];

      // Optional profile photo upload from device Gallery (runs only after creation succeeds)
      if (photoFile) {
        try {
          const fd = new FormData();
          fd.append('file', photoFile);
          const upRes = await authFetch('/api/companion/avatar/upload', {
            method: 'POST',
            body: fd,
          });
          if (upRes.ok) {
            const upData = await upRes.json();
            if (upData.profile) {
              createdProfile = upData.profile as CompanionProfile;
              nextList = nextList.map((c) => (c.id === createdProfile.id ? createdProfile : c));
            }
          }
        } catch {
          onToast('Companion created, but profile photo upload failed. You can upload it in Settings.', 'info');
        }
      }

      onToast(`${createdProfile.companionName} created.`);
      onCreated(createdProfile, nextList);
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to create companion.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-5 backdrop-blur-sm">
      <div className="flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#00D9FF]/25 bg-[#071018] text-[#F1F5F9] shadow-[0_0_40px_rgba(0,217,255,0.12)]">
        {/* Header */}
        <header className="flex h-[56px] shrink-0 items-center justify-between border-b border-white/10 bg-[#0B192B] px-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#00D9FF]/20 to-[#EC4899]/20 text-[#EC4899]">
              <UserPlus className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate font-display text-sm font-semibold text-white">
                Create AI Companion
              </h2>
              <p className="truncate text-[11px] text-[#94A3B8]">
                Custom character saved privately to your account
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 items-center justify-center rounded-full text-[#94A3B8] hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Form */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {formError && (
            <div className="rounded-xl border border-red-400/35 bg-red-500/10 px-3 py-2 text-xs text-red-200">
              {formError}
            </div>
          )}

          {/* Profile Photo Picker */}
          <div className="flex items-center gap-3.5 rounded-2xl border border-white/10 bg-[#0B192B] p-3">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={handlePhotoPick}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-dashed border-[#EC4899]/50 bg-[#071018] text-[#EC4899] hover:border-[#EC4899]"
              title="Upload profile photo from gallery"
            >
              {photoPreviewUrl ? (
                <img src={photoPreviewUrl} alt="Selected companion photo" className="h-full w-full object-cover" />
              ) : (
                <ImagePlus className="h-6 w-6" />
              )}
            </button>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-[#F1F5F9]">Profile Photo (optional)</p>
              <p className="mt-0.5 text-[11px] text-[#94A3B8]">
                Upload a photo directly from your Gallery. No default image is applied.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-full bg-[#142C45] px-3 py-1 text-[11px] font-medium text-[#E2E8F0] hover:bg-[#1b3a59]"
                >
                  {photoFile ? 'Change Photo' : 'Choose from Gallery'}
                </button>
                {photoFile && (
                  <button
                    type="button"
                    onClick={() => {
                      setPhotoFile(null);
                      setPhotoPreviewUrl(null);
                    }}
                    className="rounded-full border border-white/10 px-2.5 py-1 text-[11px] text-[#94A3B8] hover:text-white"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Core Identity */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#CBD5E1]">Name *</label>
              <input
                type="text"
                value={companionName}
                onChange={(e) => setCompanionName(e.target.value)}
                placeholder="Enter name"
                maxLength={60}
                className="w-full rounded-xl border border-white/10 bg-[#0B192B] px-3 py-2 text-sm text-white placeholder:text-[#64748B] focus:border-[#00D9FF]/60 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#CBD5E1]">Age * (18+)</label>
              <input
                type="number"
                inputMode="numeric"
                min={18}
                max={100}
                value={ageInput}
                onChange={(e) => setAgeInput(e.target.value)}
                placeholder="Enter age"
                className="w-full rounded-xl border border-white/10 bg-[#0B192B] px-3 py-2 text-sm text-white placeholder:text-[#64748B] focus:border-[#00D9FF]/60 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#CBD5E1]">Gender</label>
              <input
                type="text"
                value={gender}
                onChange={(e) => setGender(e.target.value)}
                placeholder="e.g. Female, Male, Non-binary"
                maxLength={30}
                className="w-full rounded-xl border border-white/10 bg-[#0B192B] px-3 py-2 text-sm text-white placeholder:text-[#64748B] focus:border-[#00D9FF]/60 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#CBD5E1]">Birthday</label>
              <input
                type="text"
                value={birthday}
                onChange={(e) => setBirthday(e.target.value)}
                placeholder="e.g. May 14"
                maxLength={60}
                className="w-full rounded-xl border border-white/10 bg-[#0B192B] px-3 py-2 text-sm text-white placeholder:text-[#64748B] focus:border-[#00D9FF]/60 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#CBD5E1]">Hometown</label>
              <input
                type="text"
                value={hometown}
                onChange={(e) => setHometown(e.target.value)}
                placeholder="Enter city or hometown"
                maxLength={80}
                className="w-full rounded-xl border border-white/10 bg-[#0B192B] px-3 py-2 text-sm text-white placeholder:text-[#64748B] focus:border-[#00D9FF]/60 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#CBD5E1]">Nicknames</label>
              <input
                type="text"
                value={nicknamePreference}
                onChange={(e) => setNicknamePreference(e.target.value)}
                placeholder="Optional nicknames"
                maxLength={200}
                className="w-full rounded-xl border border-white/10 bg-[#0B192B] px-3 py-2 text-sm text-white placeholder:text-[#64748B] focus:border-[#00D9FF]/60 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#CBD5E1]">Personality</label>
              <select
                value={personalityType}
                onChange={(e) => setPersonalityType(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#0B192B] px-3 py-2 text-sm text-white focus:border-[#00D9FF]/60 focus:outline-none"
              >
                <option value="">Select personality</option>
                {personalities.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#CBD5E1]">Relationship</label>
              <select
                value={relationshipStage}
                onChange={(e) => setRelationshipStage(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#0B192B] px-3 py-2 text-sm text-white focus:border-[#00D9FF]/60 focus:outline-none"
              >
                <option value="">Select relationship</option>
                <option value="friend">Friend</option>
                <option value="close_friend">Close Friend</option>
                <option value="dating">Dating / Partner</option>
                <option value="engaged">Engaged</option>
                <option value="married">Married</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#CBD5E1]">Preferred Language</label>
              <select
                value={preferredLanguage}
                onChange={(e) => setPreferredLanguage(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#0B192B] px-3 py-2 text-sm text-white focus:border-[#00D9FF]/60 focus:outline-none"
              >
                <option value="">Select language</option>
                <option value="en">English</option>
                <option value="ta">Tamil</option>
                <option value="tanglish">Tanglish</option>
                <option value="auto">Auto</option>
              </select>
            </div>

            <div>
              <label className="mb-1 flex items-center gap-1 text-xs font-medium text-[#CBD5E1]">
                <Volume2 className="h-3.5 w-3.5 text-[#00D9FF]" />
                <span>Custom Voice</span>
              </label>
              <select
                value={voiceId}
                onChange={(e) => setVoiceId(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#0B192B] px-3 py-2 text-sm text-white focus:border-[#00D9FF]/60 focus:outline-none"
              >
                <option value="">Select voice</option>
                {voices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label} ({v.gender} · {v.tone})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#CBD5E1]">Hobbies</label>
            <input
              type="text"
              value={hobbies}
              onChange={(e) => setHobbies(e.target.value)}
              placeholder="Optional hobbies & interests"
              maxLength={400}
              className="w-full rounded-xl border border-white/10 bg-[#0B192B] px-3 py-2 text-sm text-white placeholder:text-[#64748B] focus:border-[#00D9FF]/60 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 flex items-center gap-1 text-xs font-medium text-[#CBD5E1]">
              <Sparkles className="h-3.5 w-3.5 text-[#EC4899]" />
              <span>Custom Personality Notes (optional)</span>
            </label>
            <textarea
              rows={2}
              value={customInstructions}
              onChange={(e) => setCustomInstructions(e.target.value)}
              placeholder="Describe how your companion should speak or behave…"
              maxLength={2000}
              className="w-full rounded-xl border border-white/10 bg-[#0B192B] px-3 py-2 text-sm text-white placeholder:text-[#64748B] focus:border-[#00D9FF]/60 focus:outline-none resize-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="h-10 rounded-full bg-[#142C45] px-4 text-xs font-medium text-[#CBD5E1] hover:bg-[#1b3a59] disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-gradient-to-r from-[#00D9FF] to-[#EC4899] px-5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              <span>{submitting ? 'Creating…' : 'Create Companion'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
