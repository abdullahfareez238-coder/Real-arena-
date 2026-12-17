import React, { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Clock,
  Compass,
  Crosshair,
  MapPin,
  Radio,
  Shield,
  Sparkles,
  Zap,
} from 'lucide-react';
import { addDoc, collection, limit, onSnapshot, orderBy, query, serverTimestamp } from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../lib/firebase.ts';
import { distanceMeters, formatDistance, offsetCoordinates } from '../lib/geo.ts';
import { MISSION_CATALOG } from '../lib/missions.ts';
import type {
  MissionCategory,
  MissionCompletionDoc,
  MissionDefinition,
  PlayerProfile,
} from '../types/arena.ts';

interface Props {
  profile: PlayerProfile;
  currentCoords: { lat: number; lng: number } | null;
  gpsEnabled: boolean;
  missionProgress: Record<string, number>;
  onIncrementMissionProgress: (missionKey: string, amount?: number) => void;
  onRequestLocation: () => Promise<{ lat: number; lng: number } | null>;
  onOpenWorldMap: () => void;
  onOpenPlayArena: () => void;
  onAwardMissionRewards: (params: {
    xp: number;
    energyPoints: number;
    missionsCompleted: number;
  }) => Promise<void>;
}

const DEFAULT_ANCHOR = { lat: 37.7749, lng: -122.4194 };

function categoryIcon(cat: MissionCategory) {
  switch (cat) {
    case 'find_object':
      return Crosshair;
    case 'gps_checkpoint':
      return MapPin;
    case 'collect_energy':
      return Zap;
    case 'timed_challenge':
      return Clock;
    case 'hidden_ar':
      return Sparkles;
    case 'territory':
      return Shield;
  }
}

export function MissionsView({
  profile,
  currentCoords,
  gpsEnabled,
  missionProgress,
  onIncrementMissionProgress,
  onRequestLocation,
  onOpenWorldMap,
  onOpenPlayArena,
  onAwardMissionRewards,
}: Props) {
  const [completions, setCompletions] = useState<MissionCompletionDoc[]>([]);
  const [timedActive, setTimedActive] = useState(false);
  const [timedSecondsLeft, setTimedSecondsLeft] = useState(60);
  const [claimingKey, setClaimingKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    const path = `players/${profile.uid}/missionCompletions`;
    const q = query(
      collection(db, 'players', profile.uid, 'missionCompletions'),
      orderBy('completedAt', 'desc'),
      limit(30)
    );
    return onSnapshot(
      q,
      (snap) => {
        setCompletions(
          snap.docs.map((d) => ({ id: d.id, ...d.data() } as MissionCompletionDoc))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path)
    );
  }, [profile.uid]);

  useEffect(() => {
    if (!timedActive) return;
    const timer = window.setInterval(() => {
      setTimedSecondsLeft((prev) => {
        if (prev <= 1) {
          setTimedActive(false);
          setFeedback('60-Second Relay Blitz timer expired. Restart anytime to retry.');
          return 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [timedActive]);

  const anchor = currentCoords || DEFAULT_ANCHOR;

  const completedCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const c of completions) {
      map[c.missionKey] = (map[c.missionKey] || 0) + 1;
    }
    return map;
  }, [completions]);

  const handleClaimMission = async (mission: MissionDefinition) => {
    setClaimingKey(mission.key);
    setFeedback(null);
    const path = `players/${profile.uid}/missionCompletions`;
    try {
      await addDoc(collection(db, 'players', profile.uid, 'missionCompletions'), {
        uid: profile.uid,
        missionKey: mission.key,
        title: mission.title,
        category: mission.category,
        xpEarned: mission.xpReward,
        energyEarned: mission.energyReward,
        completedAt: serverTimestamp(),
      });
      await onAwardMissionRewards({
        xp: mission.xpReward,
        energyPoints: mission.energyReward,
        missionsCompleted: 1,
      });
      setFeedback(
        `Mission "${mission.title}" completed! Earned +${mission.xpReward} XP and +${mission.energyReward} Energy.`
      );
      if (mission.category === 'timed_challenge') {
        setTimedActive(false);
        setTimedSecondsLeft(60);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    } finally {
      setClaimingKey(null);
    }
  };

  const handleGpsCheckIn = async (mission: MissionDefinition, distMeters: number) => {
    setFeedback(null);
    if (!gpsEnabled) {
      const coords = await onRequestLocation();
      if (!coords) {
        setFeedback('Enable GPS location permission to verify your distance to this checkpoint.');
        return;
      }
    }
    onIncrementMissionProgress(mission.key, 1);
    setFeedback(
      `Checkpoint signal locked (${formatDistance(distMeters)} bearing ${mission.bearingDeg}°). Ready to claim!`
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">Arena Missions</h2>
          <p className="text-sm text-slate-400">
            Complete AR scanner objectives, GPS waypoints, timed blitzes, and multiplayer territory
            captures.
          </p>
        </div>
        <div className="text-xs text-slate-300 font-mono tabular-nums">
          {profile.missionsCompleted} Completed · {profile.xp} XP
        </div>
      </div>

      {feedback && (
        <div className="rounded-xl bg-cyan-500/15 border border-cyan-400/40 px-4 py-3 text-xs text-cyan-100 font-medium">
          {feedback}
        </div>
      )}

      {timedActive && (
        <div className="rounded-2xl bg-violet-500/15 border border-violet-400/45 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Clock className="w-5 h-5 text-violet-300 shrink-0" />
            <div>
              <p className="text-sm font-bold text-white">60-Second Relay Blitz Active</p>
              <p className="text-xs text-violet-200">
                Enter the AR Scanner in Play Arena and tag 2 virtual nodes before time expires.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="font-mono text-2xl font-bold text-cyan-300 tabular-nums">
              0:{String(timedSecondsLeft).padStart(2, '0')}
            </span>
            <button
              type="button"
              onClick={onOpenPlayArena}
              className="min-h-[40px] px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs whitespace-nowrap shrink-0"
            >
              Launch AR Scanner
            </button>
          </div>
        </div>
      )}

      {/* Active Mission Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {MISSION_CATALOG.map((mission) => {
          const Icon = categoryIcon(mission.category);
          const pos = offsetCoordinates(
            anchor.lat,
            anchor.lng,
            mission.distanceOffsetMeters,
            mission.bearingDeg
          );
          const dist = currentCoords
            ? distanceMeters(currentCoords.lat, currentCoords.lng, pos.lat, pos.lng)
            : mission.distanceOffsetMeters;

          const currentProgress = Math.min(
            mission.targetCount,
            missionProgress[mission.key] || 0
          );
          const readyToClaim = currentProgress >= mission.targetCount;
          const timesDone = completedCounts[mission.key] || 0;
          const pct = Math.round((currentProgress / mission.targetCount) * 100);

          return (
            <div
              key={mission.key}
              className="rounded-2xl bg-[#0d121f] border border-white/10 p-5 flex flex-col justify-between space-y-4 hover:border-cyan-400/35 transition-colors"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-300 shrink-0">
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="text-right text-xs font-mono tabular-nums">
                    <p className="text-cyan-400 font-bold">+{mission.xpReward} XP</p>
                    <p className="text-violet-300">+{mission.energyReward} Energy</p>
                  </div>
                </div>

                <div>
                  <h3 className="font-display text-lg font-bold text-white leading-snug">
                    {mission.title}
                  </h3>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                    {mission.description}
                  </p>
                </div>

                <div className="rounded-xl bg-[#07090f] border border-white/10 p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300 font-medium">{mission.objectiveLabel}</span>
                    <span className="font-mono text-cyan-300 tabular-nums">
                      {currentProgress}/{mission.targetCount}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-900 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-cyan-400 to-violet-500 transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                    <span className="flex items-center gap-1">
                      <Compass className="w-3.5 h-3.5 text-amber-400" />
                      {formatDistance(dist)} · Bearing {mission.bearingDeg}°
                    </span>
                    <span>Cleared: {timesDone}x</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                {readyToClaim ? (
                  <button
                    type="button"
                    disabled={claimingKey === mission.key}
                    onClick={() => handleClaimMission(mission)}
                    className="flex-1 min-h-[42px] rounded-xl bg-gradient-to-r from-cyan-500 to-violet-500 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {claimingKey === mission.key ? 'Claiming...' : 'Claim Mission Reward'}
                  </button>
                ) : mission.category === 'gps_checkpoint' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => handleGpsCheckIn(mission, dist)}
                      className="flex-1 min-h-[42px] rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5"
                    >
                      <MapPin className="w-4 h-4" />
                      Sync GPS Check-In
                    </button>
                    <button
                      type="button"
                      onClick={onOpenWorldMap}
                      className="min-h-[42px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
                    >
                      Map
                    </button>
                  </>
                ) : mission.category === 'timed_challenge' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setTimedSecondsLeft(60);
                        setTimedActive(true);
                        onOpenPlayArena();
                      }}
                      className="flex-1 min-h-[42px] rounded-xl bg-violet-500 hover:bg-violet-400 text-white font-bold text-xs flex items-center justify-center gap-1.5"
                    >
                      <Clock className="w-4 h-4" />
                      Start 60s Blitz
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={onOpenPlayArena}
                    className="flex-1 min-h-[42px] rounded-xl bg-[#151e33] hover:bg-cyan-500/20 border border-cyan-400/35 text-cyan-200 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors"
                  >
                    {mission.category === 'territory' ? (
                      <Radio className="w-4 h-4 text-violet-300" />
                    ) : (
                      <Camera className="w-4 h-4 text-cyan-300" />
                    )}
                    {mission.category === 'territory'
                      ? 'Deploy to Multiplayer'
                      : 'Open AR Camera Mode'}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Recent Completions History */}
      {completions.length > 0 && (
        <div className="rounded-2xl bg-[#0d121f] border border-white/10 p-5 space-y-3">
          <h3 className="font-display text-base font-bold text-white">Recent Mission Logs</h3>
          <div className="divide-y divide-white/10">
            {completions.slice(0, 6).map((c) => {
              const ms = (c.completedAt as { toMillis?: () => number })?.toMillis?.();
              return (
                <div
                  key={c.id}
                  className="py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-white">{c.title}</p>
                    <p className="text-slate-400">
                      {ms ? new Date(ms).toLocaleString() : 'Synced'}
                    </p>
                  </div>
                  <span className="font-mono text-cyan-400 tabular-nums shrink-0">
                    +{c.xpEarned} XP · +{c.energyEarned} E
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
