import React from 'react';
import {
  Crosshair,
  Map as MapIcon,
  MessageSquare,
  Play,
  Radio,
  Settings,
  User,
  Users,
  Zap,
} from 'lucide-react';
import { HERO_ARENA_IMAGE, getAvatarOption, xpBoundsForLevel } from '../lib/avatars.ts';
import type { LiveRoomSnapshot, PlayerProfile } from '../types/arena.ts';

export type NavTab =
  | 'home'
  | 'play'
  | 'friends'
  | 'messages'
  | 'profile'
  | 'map'
  | 'missions'
  | 'settings';

interface Props {
  profile: PlayerProfile;
  unreadMessages: number;
  pendingFriendRequests: number;
  friendsOnlineCount: number;
  activeRoom: LiveRoomSnapshot | null;
  onNavigate: (tab: NavTab) => void;
}

export function MainHomeView({
  profile,
  unreadMessages,
  pendingFriendRequests,
  friendsOnlineCount,
  activeRoom,
  onNavigate,
}: Props) {
  const avatar = getAvatarOption(profile.avatarId);
  const { currentFloor, nextFloor } = xpBoundsForLevel(profile.level);
  const xpPct = Math.min(
    100,
    Math.max(0, ((profile.xp - currentFloor) / Math.max(1, nextFloor - currentFloor)) * 100)
  );

  const navCards: Array<{
    tab: NavTab;
    title: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    accent: 'cyan' | 'violet';
    badge?: string;
  }> = [
    {
      tab: 'play',
      title: 'Play',
      subtitle: 'Multiplayer AR rooms, Capture, & Live Camera',
      icon: Play,
      accent: 'cyan',
      badge: activeRoom ? activeRoom.roomCode : undefined,
    },
    {
      tab: 'map',
      title: 'Map',
      subtitle: 'GPS zones, mission pins & consented friends',
      icon: MapIcon,
      accent: 'violet',
    },
    {
      tab: 'missions',
      title: 'Missions',
      subtitle: 'AR hunts, GPS checkpoints & blitz rewards',
      icon: Crosshair,
      accent: 'cyan',
    },
    {
      tab: 'friends',
      title: 'Friends',
      subtitle: `${friendsOnlineCount} online · Search & squad invites`,
      icon: Users,
      accent: 'violet',
      badge: pendingFriendRequests > 0 ? `${pendingFriendRequests} Req` : undefined,
    },
    {
      tab: 'messages',
      title: 'Messages',
      subtitle: 'Real-time private DMs & squad group chats',
      icon: MessageSquare,
      accent: 'cyan',
      badge: unreadMessages > 0 ? `${unreadMessages} New` : undefined,
    },
    {
      tab: 'profile',
      title: 'Profile',
      subtitle: `Lvl ${profile.level} · 3D Avatar, XP & achievements`,
      icon: User,
      accent: 'violet',
    },
    {
      tab: 'settings',
      title: 'Settings',
      subtitle: 'GPS consent, AR graphics, audio & account',
      icon: Settings,
      accent: 'cyan',
    },
  ];

  return (
    <div className="space-y-6">
      {/* AAA Hero Banner */}
      <section className="relative rounded-3xl overflow-hidden border border-cyan-500/30 bg-[#0d121f]">
        <img
          src={HERO_ARENA_IMAGE}
          alt="REAL ARENA"
          className="absolute inset-0 w-full h-full object-cover opacity-35"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#07090f] via-[#07090f]/85 to-transparent" />

        <div className="relative z-10 p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-4 max-w-xl">
            <div className="flex items-center gap-2 text-xs font-mono text-cyan-300 uppercase tracking-widest">
              <Radio className="w-4 h-4 text-cyan-400" />
              REAL ARENA · LIVE GPS & AR NETWORK
            </div>
            <h1 className="font-display text-3xl sm:text-5xl font-bold text-white tracking-tight leading-[1.05]">
              Step Outside. Claim the Sector.
            </h1>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
              Project 3D AR objectives into your real camera view, navigate live GPS zones, and
              challenge friends in real-time multiplayer matches.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => onNavigate('play')}
                className="min-h-[48px] px-7 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-500 hover:from-cyan-400 hover:to-violet-400 text-slate-950 font-bold text-sm flex items-center gap-2 shadow-[0_0_25px_rgba(0,212,255,0.3)] transition-all"
              >
                <Play className="w-4 h-4 fill-current" />
                {activeRoom ? `Resume ${activeRoom.roomCode}` : 'Play Multiplayer AR'}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('map')}
                className="min-h-[48px] px-5 rounded-xl bg-[#0d121f]/90 hover:bg-[#131b2e] border border-white/15 text-white font-semibold text-sm flex items-center gap-2 transition-colors"
              >
                <MapIcon className="w-4 h-4 text-cyan-400" />
                Open GPS Map
              </button>
            </div>
          </div>

          {/* Operative Telemetry Card */}
          <div className="rounded-2xl bg-[#07090f]/90 border border-white/15 p-5 w-full lg:w-80 space-y-4 shrink-0">
            <div className="flex items-center gap-3">
              <img
                src={profile.photoUrl || avatar.imageUrl}
                alt={profile.username}
                referrerPolicy="no-referrer"
                className="w-14 h-14 rounded-xl object-cover border border-cyan-400/50 bg-slate-900 shrink-0"
              />
              <div className="min-w-0">
                <p className="font-display text-lg font-bold text-white truncate">
                  {profile.displayName}
                </p>
                <p className="text-xs font-mono text-cyan-400">
                  @{profile.username} · Level {profile.level}
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs text-slate-400 tabular-nums">
                <span>XP Progress</span>
                <span className="font-mono text-slate-200">
                  {profile.xp} / {nextFloor}
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-900 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-cyan-400 to-violet-500"
                  style={{ width: `${xpPct}%` }}
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-1 text-center">
              <div className="rounded-xl bg-[#0d121f] p-2.5 border border-white/5">
                <p className="text-[11px] text-slate-400 flex items-center justify-center gap-1">
                  <Zap className="w-3 h-3 text-cyan-400" /> Energy
                </p>
                <p className="font-mono text-base font-bold text-white tabular-nums mt-0.5">
                  {profile.energyPoints}
                </p>
              </div>
              <div className="rounded-xl bg-[#0d121f] p-2.5 border border-white/5">
                <p className="text-[11px] text-slate-400">Wins</p>
                <p className="font-mono text-base font-bold text-white tabular-nums mt-0.5">
                  {profile.matchesWon}
                </p>
              </div>
              <div className="rounded-xl bg-[#0d121f] p-2.5 border border-white/5">
                <p className="text-[11px] text-slate-400">Missions</p>
                <p className="font-mono text-base font-bold text-white tabular-nums mt-0.5">
                  {profile.missionsCompleted}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main Navigation Deck (All 7 Primary Actions) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {navCards.map((card) => {
          const Icon = card.icon;
          const borderAccent =
            card.accent === 'cyan'
              ? 'hover:border-cyan-400/50'
              : 'hover:border-violet-400/50';
          const iconTone =
            card.accent === 'cyan'
              ? 'bg-cyan-500/15 text-cyan-300 border-cyan-400/30'
              : 'bg-violet-500/15 text-violet-300 border-violet-400/30';

          return (
            <button
              key={card.tab}
              type="button"
              onClick={() => onNavigate(card.tab)}
              className={`group text-left rounded-2xl bg-[#0d121f] border border-white/10 p-4 flex flex-col justify-between gap-3 transition-all ${borderAccent}`}
            >
              <div className="flex items-center justify-between">
                <div
                  className={`w-10 h-10 rounded-xl border flex items-center justify-center ${iconTone}`}
                >
                  <Icon className="w-5 h-5" />
                </div>
                {card.badge && (
                  <span className="text-xs font-mono font-bold text-cyan-300">
                    {card.badge}
                  </span>
                )}
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-white group-hover:text-cyan-200 transition-colors">
                  {card.title}
                </h2>
                <p className="text-xs text-slate-400 mt-0.5 leading-snug">{card.subtitle}</p>
              </div>
            </button>
          );
        })}
      </section>
    </div>
  );
}
