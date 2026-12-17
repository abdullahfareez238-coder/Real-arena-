import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc,
  arrayUnion,
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  Camera,
  Check,
  Copy,
  KeyRound,
  Lock,
  Play,
  Plus,
  Radio,
  Trophy,
  UserPlus,
  Users,
  Zap,
} from 'lucide-react';
import { OperationType, db, handleFirestoreError } from '../lib/firebase.ts';
import type {
  GameMode,
  LiveRoomSnapshot,
  MultiplayerRoomDoc,
  PlayerProfile,
} from '../types/arena.ts';
import { LiveCameraArena } from './LiveCameraArena.tsx';

interface Props {
  profile: PlayerProfile;
  friendsList: PlayerProfile[];
  currentCoords: { lat: number; lng: number } | null;
  wsConnected: boolean;
  roomSnapshot: LiveRoomSnapshot | null;
  soundEnabled: boolean;
  arQuality: 'high' | 'balanced';
  voiceActive: boolean;
  rtcPeerCount: number;
  voiceError: string | null;
  pendingCreateDraft?: {
    name?: string;
    isPrivate?: boolean;
    inviteFriend?: PlayerProfile;
    lat?: number;
    lng?: number;
  } | null;
  onClearPendingDraft?: () => void;
  onJoinWsRoom: (params: {
    roomId: string;
    roomCode: string;
    roomName: string;
    hostUid: string;
    mode: GameMode;
    isPrivate: boolean;
    centerLat: number;
    centerLng: number;
    radiusMeters: number;
    roundDurationSec: number;
    lat?: number;
    lng?: number;
  }) => void;
  onLeaveWsRoom: () => void;
  onStartRound: () => void;
  onResetRound: () => void;
  onSwitchTeam: () => void;
  onMovePlayer: (pos: { arenaX: number; arenaZ: number; heading: number }) => void;
  onCollectEnergy: (nodeId: string) => void;
  onCaptureMarker: (nodeId: string) => void;
  onVirtualTag: (targetUid: string) => void;
  onToggleVoice: () => Promise<void>;
  onCameraConsentGranted: () => void;
  onMissionAction: (kind: 'energy' | 'marker' | 'tag' | 'relic') => void;
  onAwardMatchStats: (delta: {
    xp?: number;
    energyPoints?: number;
    matchesPlayed?: number;
    matchesWon?: number;
    tagsScored?: number;
    markersCaptured?: number;
  }) => Promise<void>;
}

const MODE_LABELS: Record<GameMode, { title: string; subtitle: string }> = {
  capture_marker: {
    title: 'Capture-the-Marker',
    subtitle: 'Race squads to claim virtual spires and energy beacons.',
  },
  virtual_tag: {
    title: 'Virtual AR Tag',
    subtitle: 'Lock onto opponents through Live Camera AR to score scanner tags.',
  },
  energy_rush: {
    title: 'Virtual Energy Rush',
    subtitle: 'Harvest high-density Energy Cells and hidden Quantum Relics.',
  },
  team_territory: {
    title: 'Team Territory Challenge',
    subtitle: 'Alpha vs Omega territorial beacon control with passive point ticks.',
  },
};

function makeRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function MultiplayerArenaView({
  profile,
  friendsList,
  currentCoords,
  wsConnected,
  roomSnapshot,
  soundEnabled,
  arQuality,
  voiceActive,
  rtcPeerCount,
  voiceError,
  pendingCreateDraft,
  onClearPendingDraft,
  onJoinWsRoom,
  onLeaveWsRoom,
  onStartRound,
  onResetRound,
  onSwitchTeam,
  onMovePlayer,
  onCollectEnergy,
  onCaptureMarker,
  onVirtualTag,
  onToggleVoice,
  onCameraConsentGranted,
  onMissionAction,
  onAwardMatchStats,
}: Props) {
  const [rooms, setRooms] = useState<MultiplayerRoomDoc[]>([]);
  const [showArView, setShowArView] = useState(false);

  // Room builder state
  const [roomName, setRoomName] = useState(`${profile.username} Sector`);
  const [mode, setMode] = useState<GameMode>('capture_marker');
  const [isPrivate, setIsPrivate] = useState(false);
  const [maxPlayers, setMaxPlayers] = useState(8);
  const [roundDurationSec, setRoundDurationSec] = useState(180);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const rewardedRoundRef = useRef<string | null>(null);

  // Apply pre-filled room draft from Map or Friends view
  useEffect(() => {
    if (!pendingCreateDraft) return;
    if (pendingCreateDraft.name) setRoomName(pendingCreateDraft.name);
    if (typeof pendingCreateDraft.isPrivate === 'boolean') {
      setIsPrivate(pendingCreateDraft.isPrivate);
    }
  }, [pendingCreateDraft]);

  // Subscribe to visible Firestore rooms
  useEffect(() => {
    const q = query(collection(db, 'rooms'), limit(35));
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as MultiplayerRoomDoc))
          .filter(
            (r) =>
              !r.isPrivate ||
              r.hostUid === profile.uid ||
              r.memberUids.includes(profile.uid) ||
              r.invitedUids.includes(profile.uid)
          );
        list.sort((a, b) => {
          const ta = (a.updatedAt as { toMillis?: () => number })?.toMillis?.() || 0;
          const tb = (b.updatedAt as { toMillis?: () => number })?.toMillis?.() || 0;
          return tb - ta;
        });
        setRooms(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'rooms')
    );
  }, [profile.uid]);

  // Award persistent stats once per finished round
  useEffect(() => {
    if (!roomSnapshot || roomSnapshot.status !== 'finished') {
      return;
    }
    const roundKey = `${roomSnapshot.roomId}:${roomSnapshot.winnerText}`;
    if (rewardedRoundRef.current === roundKey) return;
    rewardedRoundRef.current = roundKey;

    const me = roomSnapshot.players.find((p) => p.uid === profile.uid);
    const sorted = [...roomSnapshot.players].sort((a, b) => b.score - a.score);
    const won =
      roomSnapshot.mode === 'team_territory'
        ? me?.team === 'alpha'
          ? roomSnapshot.alphaScore > roomSnapshot.omegaScore
          : roomSnapshot.omegaScore > roomSnapshot.alphaScore
        : sorted[0]?.uid === profile.uid;

    const xpEarned = Math.max(40, (me?.score || 0) + (won ? 120 : 50));
    void onAwardMatchStats({
      xp: xpEarned,
      energyPoints: me?.energyCollected || 0,
      matchesPlayed: 1,
      matchesWon: won ? 1 : 0,
      tagsScored: me?.tagsScored || 0,
      markersCaptured: me?.markersCaptured || 0,
    });

    // If host, record final status in Firestore if not already finished
    const fsRoom = rooms.find((r) => r.id === roomSnapshot.roomId);
    if (fsRoom && fsRoom.hostUid === profile.uid && fsRoom.status !== 'finished') {
      updateDoc(doc(db, 'rooms', fsRoom.id), {
        status: 'finished',
        winner: roomSnapshot.winnerText.slice(0, 60),
        updatedAt: serverTimestamp(),
      }).catch(() => {
        // Non-blocking sync
      });
    }
  }, [onAwardMatchStats, profile.uid, roomSnapshot, rooms]);

  const enterRoom = async (room: MultiplayerRoomDoc) => {
    setRoomError(null);
    try {
      if (!room.memberUids.includes(profile.uid) && room.status !== 'finished') {
        await updateDoc(doc(db, 'rooms', room.id), {
          memberUids: arrayUnion(profile.uid),
          updatedAt: serverTimestamp(),
        });
      }
      onJoinWsRoom({
        roomId: room.id,
        roomCode: room.roomCode,
        roomName: room.name,
        hostUid: room.hostUid,
        mode: room.mode,
        isPrivate: room.isPrivate,
        centerLat: room.centerLat,
        centerLng: room.centerLng,
        radiusMeters: room.radiusMeters,
        roundDurationSec: room.roundDurationSec,
        lat: currentCoords?.lat,
        lng: currentCoords?.lng,
      });
      setShowArView(true);
    } catch (err) {
      setRoomError(err instanceof Error ? err.message : 'Unable to join room.');
    }
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setRoomError(null);
    setCreatingRoom(true);
    const code = makeRoomCode();
    const center = {
      lat: pendingCreateDraft?.lat ?? currentCoords?.lat ?? 37.7749,
      lng: pendingCreateDraft?.lng ?? currentCoords?.lng ?? -122.4194,
    };
    const invitedUids = pendingCreateDraft?.inviteFriend
      ? [pendingCreateDraft.inviteFriend.uid]
      : [];

    try {
      const ref = await addDoc(collection(db, 'rooms'), {
        roomCode: code,
        hostUid: profile.uid,
        hostUsername: profile.username,
        name: (roomName.trim() || `${profile.username} Arena`).slice(0, 50),
        mode,
        isPrivate,
        status: 'lobby',
        maxPlayers: Number(maxPlayers),
        memberUids: [profile.uid],
        invitedUids,
        centerLat: center.lat,
        centerLng: center.lng,
        radiusMeters: 150,
        roundDurationSec: Number(roundDurationSec),
        winner: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      onClearPendingDraft?.();
      onJoinWsRoom({
        roomId: ref.id,
        roomCode: code,
        roomName: roomName.trim() || `${profile.username} Arena`,
        hostUid: profile.uid,
        mode,
        isPrivate,
        centerLat: center.lat,
        centerLng: center.lng,
        radiusMeters: 150,
        roundDurationSec: Number(roundDurationSec),
        lat: currentCoords?.lat,
        lng: currentCoords?.lng,
      });
      setShowArView(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'rooms');
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleJoinByCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setRoomError(null);
    const clean = joinCodeInput.trim().toUpperCase();
    if (!clean) return;
    const match = rooms.find((r) => r.roomCode.toUpperCase() === clean && r.status !== 'finished');
    if (!match) {
      setRoomError(
        'No accessible room found with that code. Private rooms require a friend invite from the host.'
      );
      return;
    }
    await enterRoom(match);
  };

  const handleInviteFriend = async (friend: PlayerProfile) => {
    if (!roomSnapshot) return;
    const fsRoom = rooms.find((r) => r.id === roomSnapshot.roomId);
    if (!fsRoom || fsRoom.hostUid !== profile.uid) return;
    try {
      await updateDoc(doc(db, 'rooms', fsRoom.id), {
        invitedUids: arrayUnion(friend.uid),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `rooms/${fsRoom.id}`);
    }
  };

  const handleHostStartRound = () => {
    if (!roomSnapshot) return;
    rewardedRoundRef.current = null;
    const fsRoom = rooms.find((r) => r.id === roomSnapshot.roomId);
    if (fsRoom && fsRoom.hostUid === profile.uid && fsRoom.status === 'lobby') {
      updateDoc(doc(db, 'rooms', fsRoom.id), {
        status: 'active',
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
    onStartRound();
  };

  const activeFsRoom = roomSnapshot
    ? rooms.find((r) => r.id === roomSnapshot.roomId) || null
    : null;

  const sortedPlayers = useMemo(() => {
    if (!roomSnapshot) return [];
    return [...roomSnapshot.players].sort((a, b) => b.score - a.score);
  }, [roomSnapshot]);

  // Inside active or lobby room
  if (roomSnapshot) {
    const isHost = roomSnapshot.hostUid === profile.uid;
    const invitableFriends = friendsList.filter(
      (f) =>
        !activeFsRoom?.invitedUids.includes(f.uid) &&
        !roomSnapshot.players.some((p) => p.uid === f.uid)
    );

    return (
      <div className="space-y-5">
        {/* Room Tactical Bar */}
        <div className="rounded-2xl bg-[#0d121f] border border-cyan-500/30 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-xl font-bold text-white">{roomSnapshot.name}</h2>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(roomSnapshot.roomCode);
                  setCopiedCode(true);
                  setTimeout(() => setCopiedCode(false), 1800);
                }}
                className="px-2.5 py-1 rounded-lg bg-[#07090f] border border-white/15 text-xs font-mono text-cyan-300 flex items-center gap-1"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {roomSnapshot.roomCode}
              </button>
              {roomSnapshot.isPrivate && (
                <span className="text-xs text-amber-300 flex items-center gap-1">
                  <Lock className="w-3.5 h-3.5" /> Private
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 font-mono tabular-nums">
              {MODE_LABELS[roomSnapshot.mode].title} · {roomSnapshot.status.toUpperCase()} ·{' '}
              {Math.floor(roomSnapshot.remainingSec / 60)}:
              {String(roomSnapshot.remainingSec % 60).padStart(2, '0')} ·{' '}
              {roomSnapshot.players.filter((p) => p.connected).length} Connected
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowArView((v) => !v)}
              className="min-h-[42px] px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Camera className="w-4 h-4" />
              {showArView ? 'View Scoreboard' : 'Enter Live AR Camera'}
            </button>
            {isHost && roomSnapshot.status !== 'active' && (
              <button
                type="button"
                onClick={handleHostStartRound}
                className="min-h-[42px] px-4 rounded-xl bg-gradient-to-r from-violet-500 to-cyan-500 text-slate-950 font-bold text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Play className="w-4 h-4" />
                {roomSnapshot.status === 'finished' ? 'Start Rematch' : 'Start Round'}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setShowArView(false);
                onLeaveWsRoom();
              }}
              className="min-h-[42px] px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
            >
              Leave Room
            </button>
          </div>
        </div>

        {roomSnapshot.status === 'finished' && (
          <div className="rounded-2xl bg-gradient-to-r from-cyan-500/20 to-violet-500/20 border border-cyan-400/40 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Trophy className="w-7 h-7 text-amber-400 shrink-0" />
              <div>
                <p className="font-display text-lg font-bold text-white">
                  {roomSnapshot.winnerText || 'Round Completed'}
                </p>
                <p className="text-xs text-slate-200">
                  Match XP, energy, tags, and captures have been saved permanently to your profile.
                </p>
              </div>
            </div>
            {isHost && (
              <button
                type="button"
                onClick={handleHostStartRound}
                className="min-h-[42px] px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs shrink-0"
              >
                Play Again
              </button>
            )}
          </div>
        )}

        {showArView ? (
          <LiveCameraArena
            profile={profile}
            roomSnapshot={roomSnapshot}
            soundEnabled={soundEnabled}
            arQuality={arQuality}
            voiceActive={voiceActive}
            rtcPeerCount={rtcPeerCount}
            voiceError={voiceError}
            onCameraConsentGranted={onCameraConsentGranted}
            onToggleVoice={onToggleVoice}
            onStartRound={handleHostStartRound}
            onResetRound={onResetRound}
            onSwitchTeam={onSwitchTeam}
            onMovePlayer={onMovePlayer}
            onCollectEnergy={onCollectEnergy}
            onCaptureMarker={onCaptureMarker}
            onVirtualTag={onVirtualTag}
            onMissionAction={onMissionAction}
            onExitArena={() => setShowArView(false)}
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Live Scoreboard */}
            <div className="lg:col-span-7 rounded-2xl bg-[#0d121f] border border-white/10 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
                  <Trophy className="w-5 h-5 text-cyan-400" />
                  Live Scoreboard
                </h3>
                <div className="text-xs font-mono tabular-nums">
                  <span className="text-cyan-400">Alpha {roomSnapshot.alphaScore}</span>
                  <span className="text-slate-500 mx-2">vs</span>
                  <span className="text-violet-400">Omega {roomSnapshot.omegaScore}</span>
                </div>
              </div>

              <div className="divide-y divide-white/10">
                {sortedPlayers.map((p, idx) => (
                  <div key={p.uid} className="py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-6 text-xs font-mono text-slate-400 tabular-nums">
                        #{idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white truncate">
                          {p.username}
                          {p.uid === profile.uid ? ' (You)' : ''}
                        </p>
                        <p className="text-xs text-slate-400 tabular-nums">
                          Team {p.team === 'alpha' ? 'Alpha' : 'Omega'} ·{' '}
                          {p.connected ? 'In Arena' : 'Disconnected'} · {p.tagsScored} Tags ·{' '}
                          {p.markersCaptured} Captures
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-base font-bold text-cyan-300 tabular-nums shrink-0">
                      {p.score} pts
                    </span>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  onClick={onSwitchTeam}
                  className="min-h-[40px] px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold"
                >
                  Switch Team
                </button>
                <button
                  type="button"
                  onClick={() => setShowArView(true)}
                  className="min-h-[40px] px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold"
                >
                  Launch AR View
                </button>
              </div>
            </div>

            {/* Invite Friends & Event Feed */}
            <div className="lg:col-span-5 space-y-5">
              {isHost && (
                <div className="rounded-2xl bg-[#0d121f] border border-white/10 p-5 space-y-3">
                  <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                    <UserPlus className="w-4 h-4 text-violet-400" />
                    Invite Friends to Room
                  </h3>
                  {invitableFriends.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      {friendsList.length === 0
                        ? 'Add friends in the Friends tab to invite them directly.'
                        : 'All friends in your roster are already invited or inside.'}
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-44 overflow-y-auto">
                      {invitableFriends.map((f) => (
                        <div
                          key={f.uid}
                          className="rounded-xl bg-[#07090f] border border-white/10 px-3 py-2 flex items-center justify-between gap-2"
                        >
                          <span className="text-xs font-semibold text-white truncate">
                            {f.username}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleInviteFriend(f)}
                            className="min-h-[34px] px-3 rounded-lg bg-violet-500/20 hover:bg-violet-500/35 border border-violet-400/40 text-violet-200 text-xs font-semibold"
                          >
                            Invite
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="rounded-2xl bg-[#0d121f] border border-white/10 p-5 space-y-3">
                <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                  <Radio className="w-4 h-4 text-cyan-400" />
                  Arena Activity Feed
                </h3>
                {roomSnapshot.recentEvents.length === 0 ? (
                  <p className="text-xs text-slate-500">Waiting for arena telemetry...</p>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto">
                    {roomSnapshot.recentEvents.map((ev) => (
                      <div
                        key={ev.id}
                        className="rounded-lg bg-[#07090f] border border-white/5 px-3 py-2 text-xs text-slate-300 flex items-center justify-between gap-2"
                      >
                        <span>{ev.text}</span>
                        <span className="text-[10px] font-mono text-slate-500 shrink-0">
                          {new Date(ev.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Solo AR Quick-Launch View
  if (showArView) {
    return (
      <div className="space-y-4">
        <LiveCameraArena
          profile={profile}
          roomSnapshot={null}
          soundEnabled={soundEnabled}
          arQuality={arQuality}
          voiceActive={voiceActive}
          rtcPeerCount={rtcPeerCount}
          voiceError={voiceError}
          onCameraConsentGranted={onCameraConsentGranted}
          onToggleVoice={onToggleVoice}
          onStartRound={() => {}}
          onResetRound={() => {}}
          onSwitchTeam={() => {}}
          onMovePlayer={() => {}}
          onCollectEnergy={() => {}}
          onCaptureMarker={() => {}}
          onVirtualTag={() => {}}
          onMissionAction={onMissionAction}
          onExitArena={() => setShowArView(false)}
        />
      </div>
    );
  }

  const activeRooms = rooms.filter((r) => r.status !== 'finished');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">Multiplayer Arena</h2>
          <p className="text-sm text-slate-400">
            Host public or private GPS AR matches, join by room code, or open Live Camera Mode.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs font-mono text-slate-400">
            Sync: {wsConnected ? 'Live WebSocket' : 'Reconnecting'}
          </span>
          <button
            type="button"
            onClick={() => setShowArView(true)}
            className="min-h-[42px] px-4 rounded-xl bg-[#0d121f] border border-cyan-400/40 hover:border-cyan-400 text-cyan-200 text-xs font-semibold flex items-center gap-1.5"
          >
            <Camera className="w-4 h-4" />
            Camera AR Preview
          </button>
        </div>
      </div>

      {roomError && (
        <div className="rounded-xl bg-red-500/15 border border-red-500/35 px-4 py-3 text-xs text-red-200">
          {roomError}
        </div>
      )}

      {pendingCreateDraft?.inviteFriend && (
        <div className="rounded-xl bg-violet-500/15 border border-violet-400/40 px-4 py-3 text-xs text-violet-200 flex items-center justify-between">
          <span>
            Private room pre-configured to invite{' '}
            <strong>{pendingCreateDraft.inviteFriend.username}</strong>.
          </span>
          <button
            type="button"
            onClick={onClearPendingDraft}
            className="text-violet-300 underline"
          >
            Clear
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Create Room Form */}
        <form
          onSubmit={handleCreateRoom}
          className="lg:col-span-5 rounded-2xl bg-[#0d121f] border border-white/10 p-5 space-y-4"
        >
          <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
            <Plus className="w-5 h-5 text-cyan-400" />
            Host Multiplayer Match
          </h3>

          <label className="block space-y-1">
            <span className="text-xs text-slate-400">Room Name</span>
            <input
              type="text"
              required
              minLength={3}
              maxLength={50}
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              className="w-full min-h-[42px] rounded-xl bg-[#07090f] border border-white/15 px-3 text-sm text-white focus:outline-none focus:border-cyan-400"
            />
          </label>

          <div className="space-y-1.5">
            <span className="text-xs text-slate-400">Game Mode</span>
            <div className="grid grid-cols-2 gap-2">
              {(Object.keys(MODE_LABELS) as GameMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={`rounded-xl p-2.5 text-left border transition-colors ${
                    mode === m
                      ? 'bg-cyan-500/15 border-cyan-400 text-white'
                      : 'bg-[#07090f] border-white/10 text-slate-400 hover:border-white/25'
                  }`}
                >
                  <p className="text-xs font-bold leading-tight">{MODE_LABELS[m].title}</p>
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-400">{MODE_LABELS[mode].subtitle}</p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs text-slate-400">Max Players</span>
              <select
                value={maxPlayers}
                onChange={(e) => setMaxPlayers(Number(e.target.value))}
                className="w-full min-h-[42px] rounded-xl bg-[#07090f] border border-white/15 px-3 text-sm text-white"
              >
                {[2, 4, 6, 8, 12, 16].map((n) => (
                  <option key={n} value={n}>
                    Up to {n}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-slate-400">Round Timer</span>
              <select
                value={roundDurationSec}
                onChange={(e) => setRoundDurationSec(Number(e.target.value))}
                className="w-full min-h-[42px] rounded-xl bg-[#07090f] border border-white/15 px-3 text-sm text-white"
              >
                <option value={60}>60 seconds</option>
                <option value={180}>3 minutes</option>
                <option value={300}>5 minutes</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setIsPrivate(false)}
              className={`min-h-[40px] rounded-xl text-xs font-semibold border ${
                !isPrivate
                  ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                  : 'bg-[#07090f] border-white/10 text-slate-400'
              }`}
            >
              Public Arena
            </button>
            <button
              type="button"
              onClick={() => setIsPrivate(true)}
              className={`min-h-[40px] rounded-xl text-xs font-semibold border ${
                isPrivate
                  ? 'bg-violet-500/20 border-violet-400 text-violet-200'
                  : 'bg-[#07090f] border-white/10 text-slate-400'
              }`}
            >
              Private Room
            </button>
          </div>

          <button
            type="submit"
            disabled={creatingRoom}
            className="w-full min-h-[46px] rounded-xl bg-gradient-to-r from-cyan-500 to-violet-500 hover:from-cyan-400 hover:to-violet-400 text-slate-950 font-bold text-sm transition-colors"
          >
            {creatingRoom ? 'Deploying Room...' : 'Create & Enter Arena'}
          </button>
        </form>

        {/* Join by Code & Open Rooms List */}
        <div className="lg:col-span-7 space-y-5">
          <form
            onSubmit={handleJoinByCode}
            className="rounded-2xl bg-[#0d121f] border border-white/10 p-4 flex items-center gap-2"
          >
            <KeyRound className="w-4 h-4 text-violet-400 shrink-0" />
            <input
              type="text"
              value={joinCodeInput}
              onChange={(e) => setJoinCodeInput(e.target.value)}
              placeholder="Enter room invite code (e.g. AR7X9P)..."
              className="flex-1 min-h-[42px] bg-[#07090f] border border-white/15 rounded-xl px-3 text-sm text-white uppercase font-mono placeholder:normal-case placeholder:font-sans placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
            <button
              type="submit"
              className="min-h-[42px] px-4 rounded-xl bg-violet-500 hover:bg-violet-400 text-white font-semibold text-xs whitespace-nowrap shrink-0"
            >
              Join Code
            </button>
          </form>

          <div className="rounded-2xl bg-[#0d121f] border border-white/10 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
                <Users className="w-5 h-5 text-cyan-400" />
                Active & Invited Rooms
              </h3>
              <span className="text-xs text-slate-400 tabular-nums">
                {activeRooms.length} Available
              </span>
            </div>

            {activeRooms.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <Zap className="w-7 h-7 text-slate-600 mx-auto" />
                <p className="text-sm font-semibold text-slate-300">No active rooms right now</p>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  Host a new match on the left and invite friends to play real-time AR Capture,
                  Virtual Tag, or Team Territory.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {activeRooms.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-xl bg-[#07090f] border border-white/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-bold text-white truncate">{r.name}</p>
                        <span className="text-[11px] font-mono text-cyan-300">
                          {r.roomCode}
                        </span>
                        {r.isPrivate && <Lock className="w-3.5 h-3.5 text-amber-400" />}
                      </div>
                      <p className="text-xs text-slate-400 tabular-nums">
                        {MODE_LABELS[r.mode].title} · Host @{r.hostUsername} ·{' '}
                        {r.memberUids.length}/{r.maxPlayers} Operatives · {r.status.toUpperCase()}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => enterRoom(r)}
                      className="min-h-[42px] px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs whitespace-nowrap shrink-0"
                    >
                      Enter Arena
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
