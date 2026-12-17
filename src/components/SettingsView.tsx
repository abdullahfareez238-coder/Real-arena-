import React, { useState } from 'react';
import { Camera, LogOut, MapPin, Shield, Volume2 } from 'lucide-react';
import type { PlayerPrivateAccount, PlayerProfile } from '../types/arena.ts';

interface Props {
  profile: PlayerProfile;
  privateAccount: PlayerPrivateAccount | null;
  currentCoords: { lat: number; lng: number } | null;
  onUpdateSettings: (
    patch: Partial<
      Pick<
        PlayerPrivateAccount,
        'soundEffects' | 'haptics' | 'arQuality' | 'locationConsent' | 'cameraConsent'
      >
    >
  ) => Promise<void>;
  onToggleLocationSharing: (enabled: boolean, lat?: number, lng?: number) => Promise<void>;
  onRequestLocation: () => Promise<{ lat: number; lng: number } | null>;
  onLogOut: () => Promise<void>;
}

export function SettingsView({
  profile,
  privateAccount,
  currentCoords,
  onUpdateSettings,
  onToggleLocationSharing,
  onRequestLocation,
  onLogOut,
}: Props) {
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const handleToggleFriendLocation = async () => {
    setStatusNote(null);
    const next = !profile.shareLocationWithFriends;
    if (next) {
      const coords = currentCoords || (await onRequestLocation());
      if (!coords) {
        setStatusNote('Location permission is required before sharing approximate position with friends.');
        return;
      }
      await onUpdateSettings({ locationConsent: true });
      await onToggleLocationSharing(true, coords.lat, coords.lng);
      setStatusNote('Approximate location sharing enabled for accepted friends.');
    } else {
      await onToggleLocationSharing(false);
      setStatusNote('Location sharing disabled. Your coordinates have been cleared.');
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h2 className="font-display text-2xl font-bold text-white">Arena Settings & Privacy</h2>
        <p className="text-sm text-slate-400">
          Manage location privacy, camera permissions, audio feedback, and account security.
        </p>
      </div>

      {statusNote && (
        <div className="rounded-xl bg-cyan-500/10 border border-cyan-400/30 px-4 py-3 text-xs text-cyan-200">
          {statusNote}
        </div>
      )}

      {/* Privacy & Location Consent */}
      <div className="rounded-2xl bg-[#0d121f] border border-white/10 p-5 space-y-4">
        <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
          <Shield className="w-4 h-4 text-cyan-400" />
          Location & Camera Privacy
        </h3>

        <div className="flex items-center justify-between gap-4 py-2 border-b border-white/10">
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-white flex items-center gap-2">
              <MapPin className="w-4 h-4 text-violet-400" />
              Share Approximate Location with Friends
            </p>
            <p className="text-xs text-slate-400">
              Disabled by default. Coordinates are rounded (~110 m) and never revealed without your
              explicit consent.
            </p>
          </div>
          <button
            type="button"
            onClick={handleToggleFriendLocation}
            className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold shrink-0 transition-colors ${
              profile.shareLocationWithFriends
                ? 'bg-cyan-500 text-slate-950'
                : 'bg-slate-800 text-slate-300 border border-white/10'
            }`}
          >
            {profile.shareLocationWithFriends ? 'Enabled' : 'Disabled'}
          </button>
        </div>

        <div className="flex items-center justify-between gap-4 py-2">
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-white flex items-center gap-2">
              <Camera className="w-4 h-4 text-cyan-400" />
              Camera & AR Permissions
            </p>
            <p className="text-xs text-slate-400">
              Camera access is requested only when entering Live Camera Mode.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-300">
            {privateAccount?.cameraConsent ? 'Authorized' : 'On-Demand'}
          </span>
        </div>
      </div>

      {/* Audio & Graphics */}
      <div className="rounded-2xl bg-[#0d121f] border border-white/10 p-5 space-y-4">
        <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
          <Volume2 className="w-4 h-4 text-violet-400" />
          Gameplay Preferences
        </h3>

        <div className="flex items-center justify-between gap-4 py-2 border-b border-white/10">
          <div>
            <p className="text-sm font-semibold text-white">Tactical Sound Effects</p>
            <p className="text-xs text-slate-400">Web Audio synth cues for AR tags and captures.</p>
          </div>
          <button
            type="button"
            onClick={() =>
              onUpdateSettings({ soundEffects: !(privateAccount?.soundEffects ?? true) })
            }
            className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold ${
              privateAccount?.soundEffects ?? true
                ? 'bg-cyan-500 text-slate-950'
                : 'bg-slate-800 text-slate-300'
            }`}
          >
            {privateAccount?.soundEffects ?? true ? 'On' : 'Off'}
          </button>
        </div>

        <div className="flex items-center justify-between gap-4 py-2">
          <div>
            <p className="text-sm font-semibold text-white">3D AR Rendering Quality</p>
            <p className="text-xs text-slate-400">Balance battery life on Android devices.</p>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#07090f] border border-white/10">
            {(['high', 'balanced'] as const).map((tier) => (
              <button
                key={tier}
                type="button"
                onClick={() => onUpdateSettings({ arQuality: tier })}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold capitalize ${
                  (privateAccount?.arQuality ?? 'high') === tier
                    ? 'bg-violet-500 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {tier}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Account */}
      <div className="rounded-2xl bg-[#0d121f] border border-white/10 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-white">Signed in as @{profile.username}</p>
          <p className="text-xs text-slate-400">
            {privateAccount?.email || 'Account synced across devices via Firebase'}
          </p>
        </div>
        <button
          type="button"
          onClick={onLogOut}
          className="min-h-[44px] px-5 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/35 text-red-200 font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
        >
          <LogOut className="w-4 h-4" />
          Log Out
        </button>
      </div>
    </div>
  );
}
