import React, { useState } from 'react';
import { Award, Check, Flame, Shield, Trophy, Zap } from 'lucide-react';
import {
  ACHIEVEMENT_CATALOG,
  AVATAR_OPTIONS,
  getAvatarOption,
  xpBoundsForLevel,
} from '../lib/avatars.ts';
import type { AvatarId, PlayerProfile } from '../types/arena.ts';
import { ThreeAvatarCanvas } from './ThreeAvatarCanvas.tsx';

interface Props {
  profile: PlayerProfile;
  onUpdateAppearance: (params: {
    displayName: string;
    avatarId: AvatarId;
    photoUrl?: string;
  }) => Promise<void>;
}

export function ProfileView({ profile, onUpdateAppearance }: Props) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [avatarId, setAvatarId] = useState<AvatarId>(profile.avatarId);
  const [photoUrl, setPhotoUrl] = useState(profile.photoUrl || '');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const { currentFloor, nextFloor } = xpBoundsForLevel(profile.level);
  const xpProgress = Math.min(
    100,
    Math.max(0, ((profile.xp - currentFloor) / Math.max(1, nextFloor - currentFloor)) * 100)
  );
  const activeAvatar = getAvatarOption(avatarId);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    try {
      await onUpdateAppearance({ displayName, avatarId, photoUrl });
      setSavedNotice(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Interactive 3D Avatar Viewport */}
        <div className="lg:col-span-5 rounded-2xl bg-[#0d121f] border border-white/10 overflow-hidden flex flex-col">
          <div className="h-[320px] relative">
            <ThreeAvatarCanvas avatarId={avatarId} />
            <div className="absolute bottom-3 left-3 right-3 rounded-xl bg-black/65 border border-white/10 px-3.5 py-2 flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-white">{activeAvatar.name} Rig</p>
                <p className="text-[11px] text-slate-400">Drag to inspect 3D operative</p>
              </div>
              <span className="text-xs font-mono text-cyan-400 tabular-nums">
                LVL {profile.level}
              </span>
            </div>
          </div>

          <div className="p-4 border-t border-white/10 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">Experience Progress</span>
              <span className="font-mono text-slate-200 tabular-nums">
                {profile.xp} / {nextFloor} XP
              </span>
            </div>
            <div className="h-2.5 rounded-full bg-slate-900 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-cyan-400 to-violet-500 transition-all"
                style={{ width: `${xpProgress}%` }}
              />
            </div>
          </div>
        </div>

        {/* Profile Identity & Customization */}
        <div className="lg:col-span-7 rounded-2xl bg-[#0d121f] border border-white/10 p-5 flex flex-col justify-between space-y-5">
          <div className="flex items-center gap-4">
            <img
              src={profile.photoUrl || activeAvatar.imageUrl}
              alt={profile.username}
              referrerPolicy="no-referrer"
              className="w-16 h-16 rounded-2xl object-cover border border-cyan-400/40 bg-slate-900 shrink-0"
            />
            <div className="min-w-0">
              <h2 className="font-display text-2xl font-bold text-white truncate">
                {profile.displayName}
              </h2>
              <p className="text-xs text-slate-400 font-mono">
                @{profile.username} · {profile.onlineStatus}
              </p>
            </div>
          </div>

          {/* Career Statistics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl bg-[#07090f] border border-white/10 p-3">
              <div className="flex items-center gap-1.5 text-xs text-slate-400">
                <Zap className="w-3.5 h-3.5 text-cyan-400" />
                Energy
              </div>
              <p className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
                {profile.energyPoints}
              </p>
            </div>
            <div className="rounded-xl bg-[#07090f] border border-white/10 p-3">
              <div className="flex items-center gap-1.5 text-xs text-slate-400">
                <Trophy className="w-3.5 h-3.5 text-violet-400" />
                Wins
              </div>
              <p className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
                {profile.matchesWon}/{profile.matchesPlayed}
              </p>
            </div>
            <div className="rounded-xl bg-[#07090f] border border-white/10 p-3">
              <div className="flex items-center gap-1.5 text-xs text-slate-400">
                <Flame className="w-3.5 h-3.5 text-cyan-400" />
                AR Tags
              </div>
              <p className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
                {profile.tagsScored}
              </p>
            </div>
            <div className="rounded-xl bg-[#07090f] border border-white/10 p-3">
              <div className="flex items-center gap-1.5 text-xs text-slate-400">
                <Shield className="w-3.5 h-3.5 text-violet-400" />
                Captures
              </div>
              <p className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
                {profile.markersCaptured}
              </p>
            </div>
          </div>

          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs text-slate-400">Display Name</span>
                <input
                  type="text"
                  required
                  maxLength={40}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl bg-[#07090f] border border-white/15 px-3 text-sm text-white focus:outline-none focus:border-cyan-400"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-slate-400">Custom Profile Photo URL (Optional)</span>
                <input
                  type="url"
                  maxLength={500}
                  value={photoUrl}
                  onChange={(e) => setPhotoUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full min-h-[42px] rounded-xl bg-[#07090f] border border-white/15 px-3 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-cyan-400"
                />
              </label>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs text-slate-400">3D Avatar Loadout</span>
              <div className="grid grid-cols-4 gap-2">
                {AVATAR_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setAvatarId(opt.id)}
                    className={`rounded-xl p-1.5 border transition-colors ${
                      avatarId === opt.id
                        ? 'border-cyan-400 bg-cyan-500/15'
                        : 'border-white/10 bg-[#07090f] hover:border-white/25'
                    }`}
                  >
                    <img
                      src={opt.imageUrl}
                      alt={opt.name}
                      referrerPolicy="no-referrer"
                      className="w-full aspect-square rounded-lg object-cover"
                    />
                    <span className="block text-[11px] font-medium text-white mt-1 truncate">
                      {opt.name}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3">
              {savedNotice ? (
                <span className="text-xs text-cyan-400 flex items-center gap-1">
                  <Check className="w-4 h-4" /> Profile saved permanently
                </span>
              ) : (
                <span className="text-xs text-slate-500">
                  Missions Completed: {profile.missionsCompleted}
                </span>
              )}
              <button
                type="submit"
                disabled={saving}
                className="min-h-[42px] px-5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-sm transition-colors"
              >
                {saving ? 'Saving...' : 'Save Profile'}
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Achievements */}
      <div className="rounded-2xl bg-[#0d121f] border border-white/10 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
            <Award className="w-5 h-5 text-violet-400" />
            Achievements
          </h3>
          <span className="text-xs text-slate-400 tabular-nums">
            {profile.achievements.length} / {ACHIEVEMENT_CATALOG.length} Unlocked
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {ACHIEVEMENT_CATALOG.map((ach) => {
            const unlocked = profile.achievements.includes(ach.id);
            return (
              <div
                key={ach.id}
                className={`rounded-xl p-3.5 border ${
                  unlocked
                    ? 'bg-cyan-500/10 border-cyan-400/35'
                    : 'bg-[#07090f] border-white/5 opacity-60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-white">{ach.title}</p>
                  <span
                    className={`text-[11px] font-medium ${
                      unlocked ? 'text-cyan-400' : 'text-slate-500'
                    }`}
                  >
                    {unlocked ? 'Unlocked' : 'Locked'}
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-1">{ach.description}</p>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
