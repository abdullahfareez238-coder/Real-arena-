import React, { useCallback, useEffect, useRef, useState } from 'react';
import { arrayUnion, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  Bell,
  Crosshair,
  Home,
  Map as MapIcon,
  MessageSquare,
  Play,
  Settings,
  User,
  Users,
} from 'lucide-react';
import { AuthScreen } from './components/AuthScreen.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { FriendsView } from './components/FriendsView.tsx';
import { MainHomeView, type NavTab } from './components/MainHomeView.tsx';
import { MessagesView } from './components/MessagesView.tsx';
import { MissionsView } from './components/MissionsView.tsx';
import { MultiplayerArenaView } from './components/MultiplayerArenaView.tsx';
import { ProfileView } from './components/ProfileView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { WorldMapView } from './components/WorldMapView.tsx';
import { AuthProfileProvider, useAuthProfile } from './hooks/useAuthProfile.tsx';
import { useMultiplayerClient } from './hooks/useMultiplayerClient.tsx';
import { useSocialAndChat } from './hooks/useSocialAndChat.tsx';
import { getAvatarOption } from './lib/avatars.ts';
import { db } from './lib/firebase.ts';
import type { MultiplayerRoomDoc, PlayerProfile } from './types/arena.ts';

function ArenaShell() {
  const {
    authReady,
    firebaseUser,
    profile,
    privateAccount,
    profileLoading,
    needsEmailVerification,
    logOut,
    updateProfileAppearance,
    updateSettings,
    setLocationSharing,
    awardPlayerStats,
  } = useAuthProfile();

  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [currentCoords, setCurrentCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [gpsEnabled, setGpsEnabled] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [toastNotification, setToastNotification] = useState<string | null>(null);
  const [missionProgress, setMissionProgress] = useState<Record<string, number>>({});
  const [pendingCreateDraft, setPendingCreateDraft] = useState<{
    name?: string;
    isPrivate?: boolean;
    inviteFriend?: PlayerProfile;
    lat?: number;
    lng?: number;
  } | null>(null);

  const social = useSocialAndChat(profile, authReady);
  const multiplayer = useMultiplayerClient(profile);

  const prevUnreadRef = useRef(0);
  const prevRequestsRef = useRef(0);

  // Toast alert for incoming messages or friend requests
  useEffect(() => {
    if (social.unreadCount > prevUnreadRef.current && activeTab !== 'messages') {
      setToastNotification('New message received in Squad Comms.');
    }
    prevUnreadRef.current = social.unreadCount;
  }, [activeTab, social.unreadCount]);

  useEffect(() => {
    if (
      social.incomingRequests.length > prevRequestsRef.current &&
      activeTab !== 'friends'
    ) {
      setToastNotification('New friend request received.');
    }
    prevRequestsRef.current = social.incomingRequests.length;
  }, [activeTab, social.incomingRequests.length]);

  useEffect(() => {
    if (!toastNotification) return;
    const t = window.setTimeout(() => setToastNotification(null), 4500);
    return () => window.clearTimeout(t);
  }, [toastNotification]);

  // On-demand GPS permission & coordinate request (never triggered automatically before user asks)
  const requestLocation = useCallback(async (): Promise<{ lat: number; lng: number } | null> => {
    setGpsError(null);
    if (!navigator.geolocation) {
      setGpsError('Geolocation is unsupported in this browser.');
      return null;
    }

    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          setCurrentCoords(coords);
          setGpsEnabled(true);
          if (profile?.shareLocationWithFriends) {
            void setLocationSharing(true, coords.lat, coords.lng);
          }
          resolve(coords);
        },
        () => {
          setGpsError('Location permission denied or GPS signal unavailable.');
          resolve(null);
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 }
      );
    });
  }, [profile?.shareLocationWithFriends, setLocationSharing]);

  const incrementMissionProgress = useCallback((missionKey: string, amount = 1) => {
    setMissionProgress((prev) => ({
      ...prev,
      [missionKey]: (prev[missionKey] || 0) + amount,
    }));
  }, []);

  const handleArMissionAction = useCallback(
    (kind: 'energy' | 'marker' | 'tag' | 'relic') => {
      if (kind === 'energy') {
        incrementMissionProgress('harvest_flux_cells', 1);
        incrementMissionProgress('find_quantum_core', 1);
        incrementMissionProgress('sprint_timed_protocol', 1);
      } else if (kind === 'relic') {
        incrementMissionProgress('hidden_ar_sigils', 1);
        incrementMissionProgress('find_quantum_core', 1);
        incrementMissionProgress('sprint_timed_protocol', 1);
      } else if (kind === 'marker') {
        incrementMissionProgress('territory_dominion', 1);
        incrementMissionProgress('sprint_timed_protocol', 1);
      } else if (kind === 'tag') {
        incrementMissionProgress('sprint_timed_protocol', 1);
      }
    },
    [incrementMissionProgress]
  );

  const handleJoinRoomFromMap = useCallback(
    async (room: MultiplayerRoomDoc) => {
      if (!profile) return;
      if (!room.memberUids.includes(profile.uid) && room.status !== 'finished') {
        await updateDoc(doc(db, 'rooms', room.id), {
          memberUids: arrayUnion(profile.uid),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      multiplayer.joinRoom({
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
      setActiveTab('play');
    },
    [currentCoords?.lat, currentCoords?.lng, multiplayer, profile]
  );

  if (!authReady || (firebaseUser && !needsEmailVerification && profileLoading)) {
    return (
      <div className="min-h-screen bg-[#07090f] text-slate-100 flex flex-col items-center justify-center p-6 space-y-4">
        <div className="w-12 h-12 rounded-2xl border-2 border-cyan-400/30 border-t-cyan-400 animate-spin" />
        <div className="text-center space-y-1">
          <p className="font-display text-lg font-bold tracking-wider text-white">REAL ARENA</p>
          <p className="text-xs text-slate-400">Synchronizing operative profile...</p>
        </div>
      </div>
    );
  }

  if (!firebaseUser || needsEmailVerification || !profile) {
    return <AuthScreen />;
  }

  const avatar = getAvatarOption(profile.avatarId);
  const friendsOnlineCount = social.friendsList.filter(
    (f) =>
      multiplayer.onlineUids.includes(f.uid) ||
      f.onlineStatus === 'online' ||
      f.onlineStatus === 'in_match'
  ).length;

  const desktopNavItems: Array<{ tab: NavTab; label: string; badge?: number }> = [
    { tab: 'home', label: 'Home' },
    { tab: 'play', label: 'Play' },
    { tab: 'map', label: 'Map' },
    { tab: 'missions', label: 'Missions' },
    { tab: 'friends', label: 'Friends', badge: social.incomingRequests.length },
    { tab: 'messages', label: 'Messages', badge: social.unreadCount },
  ];

  const mobileThumbItems: Array<{
    tab: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { tab: 'home', label: 'Home', icon: Home },
    { tab: 'play', label: 'Play', icon: Play },
    { tab: 'map', label: 'Map', icon: MapIcon },
    { tab: 'missions', label: 'Missions', icon: Crosshair },
    {
      tab: 'messages',
      label: 'Comms',
      icon: MessageSquare,
      badge: social.unreadCount + social.incomingRequests.length,
    },
  ];

  return (
    <div className="min-h-screen bg-[#07090f] text-slate-100 pb-24 md:pb-10">
      {/* Top 3-Zone Header */}
      <header className="sticky top-0 z-40 bg-[#07090f]/95 backdrop-blur border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          {/* Brand */}
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            className="flex items-center gap-2.5 text-left shrink-0"
          >
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-400 to-violet-500 flex items-center justify-center text-slate-950 font-display font-bold text-sm">
              RA
            </div>
            <span className="font-display text-lg font-bold tracking-wider text-white">
              REAL ARENA
            </span>
          </button>

          {/* Desktop Navigation */}
          <nav className="hidden md:flex items-center gap-1" aria-label="Primary Navigation">
            {desktopNavItems.map((item) => {
              const active = activeTab === item.tab;
              return (
                <button
                  key={item.tab}
                  type="button"
                  onClick={() => setActiveTab(item.tab)}
                  className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-400/40'
                      : 'text-slate-300 hover:text-white hover:bg-white/5 border border-transparent'
                  }`}
                >
                  {item.label}
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span className="px-1.5 py-0.5 rounded-md bg-violet-500 text-white text-[10px] font-mono leading-none">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Profile & Settings Utility */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              className={`min-h-[40px] px-2.5 rounded-xl border flex items-center gap-2 transition-colors ${
                activeTab === 'profile'
                  ? 'border-cyan-400/50 bg-cyan-500/10'
                  : 'border-white/10 bg-[#0d121f] hover:border-white/25'
              }`}
            >
              <img
                src={profile.photoUrl || avatar.imageUrl}
                alt={profile.username}
                referrerPolicy="no-referrer"
                className="w-7 h-7 rounded-lg object-cover"
              />
              <span className="text-xs font-semibold text-white hidden sm:inline max-w-[110px] truncate">
                {profile.username}
              </span>
              <span className="text-[11px] font-mono text-cyan-400 tabular-nums">
                L{profile.level}
              </span>
            </button>

            <button
              type="button"
              aria-label="Friends"
              onClick={() => setActiveTab('friends')}
              className="md:hidden min-w-[40px] min-h-[40px] rounded-xl bg-[#0d121f] border border-white/10 flex items-center justify-center text-slate-300 relative"
            >
              <Users className="w-4 h-4" />
              {social.incomingRequests.length > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-violet-500 text-[10px] font-bold text-white flex items-center justify-center">
                  {social.incomingRequests.length}
                </span>
              )}
            </button>

            <button
              type="button"
              aria-label="Settings"
              onClick={() => setActiveTab('settings')}
              className={`min-w-[40px] min-h-[40px] rounded-xl border flex items-center justify-center transition-colors ${
                activeTab === 'settings'
                  ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-300'
                  : 'border-white/10 bg-[#0d121f] text-slate-300 hover:text-white'
              }`}
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Real-Time Message / Request Notification Toast */}
      {toastNotification && (
        <div className="fixed top-20 right-4 z-50 rounded-xl bg-[#0d121f] border border-cyan-400/50 px-4 py-3 shadow-2xl flex items-center gap-3 max-w-xs">
          <Bell className="w-4 h-4 text-cyan-400 shrink-0" />
          <p className="text-xs text-slate-100">{toastNotification}</p>
        </div>
      )}

      {/* Main Content Container */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-6">
        {activeTab === 'home' && (
          <MainHomeView
            profile={profile}
            unreadMessages={social.unreadCount}
            pendingFriendRequests={social.incomingRequests.length}
            friendsOnlineCount={friendsOnlineCount}
            activeRoom={multiplayer.roomSnapshot}
            onNavigate={setActiveTab}
          />
        )}

        {activeTab === 'play' && (
          <MultiplayerArenaView
            profile={profile}
            friendsList={social.friendsList}
            currentCoords={currentCoords}
            wsConnected={multiplayer.wsConnected}
            roomSnapshot={multiplayer.roomSnapshot}
            soundEnabled={privateAccount?.soundEffects ?? true}
            arQuality={privateAccount?.arQuality ?? 'high'}
            voiceActive={multiplayer.voiceActive}
            rtcPeerCount={multiplayer.rtcPeerCount}
            voiceError={multiplayer.voiceError}
            pendingCreateDraft={pendingCreateDraft}
            onClearPendingDraft={() => setPendingCreateDraft(null)}
            onJoinWsRoom={multiplayer.joinRoom}
            onLeaveWsRoom={multiplayer.leaveRoom}
            onStartRound={multiplayer.startRound}
            onResetRound={multiplayer.resetRound}
            onSwitchTeam={multiplayer.switchTeam}
            onMovePlayer={multiplayer.sendPosition}
            onCollectEnergy={multiplayer.collectEnergyNode}
            onCaptureMarker={multiplayer.captureMarkerNode}
            onVirtualTag={multiplayer.virtualTagPlayer}
            onToggleVoice={multiplayer.toggleSquadVoice}
            onCameraConsentGranted={() => {
              void updateSettings({ cameraConsent: true });
            }}
            onMissionAction={handleArMissionAction}
            onAwardMatchStats={awardPlayerStats}
          />
        )}

        {activeTab === 'map' && (
          <WorldMapView
            profile={profile}
            friendsList={social.friendsList}
            currentCoords={currentCoords}
            gpsEnabled={gpsEnabled}
            gpsError={gpsError}
            onRequestLocation={requestLocation}
            onJoinRoomFromMap={handleJoinRoomFromMap}
            onCreateRoomAtCoords={(coords, zoneName) => {
              setPendingCreateDraft({
                name: zoneName || `${profile.username} GPS Arena`,
                isPrivate: false,
                lat: coords.lat,
                lng: coords.lng,
              });
              setActiveTab('play');
            }}
            onCompleteGpsMission={async (missionKey) => {
              incrementMissionProgress(missionKey, 1);
            }}
          />
        )}

        {activeTab === 'missions' && (
          <MissionsView
            profile={profile}
            currentCoords={currentCoords}
            gpsEnabled={gpsEnabled}
            missionProgress={missionProgress}
            onIncrementMissionProgress={incrementMissionProgress}
            onRequestLocation={requestLocation}
            onOpenWorldMap={() => setActiveTab('map')}
            onOpenPlayArena={() => setActiveTab('play')}
            onAwardMissionRewards={awardPlayerStats}
          />
        )}

        {activeTab === 'friends' && (
          <FriendsView
            myProfile={profile}
            friendsList={social.friendsList}
            incomingRequests={social.incomingRequests}
            outgoingRequests={social.outgoingRequests}
            onlineUids={multiplayer.onlineUids}
            onSearchPlayers={social.searchPlayersByUsername}
            onSendRequest={social.sendFriendRequest}
            onAcceptRequest={social.acceptFriendRequest}
            onRejectRequest={social.rejectFriendRequest}
            onRemoveFriend={social.removeFriend}
            onOpenChat={async (friend) => {
              await social.openOrCreateDirectChat(friend);
              setActiveTab('messages');
            }}
            onInviteToPrivateRoom={async (friend) => {
              setPendingCreateDraft({
                name: `${profile.username} vs ${friend.username}`,
                isPrivate: true,
                inviteFriend: friend,
              });
              setActiveTab('play');
            }}
          />
        )}

        {activeTab === 'messages' && (
          <MessagesView
            myProfile={profile}
            friendsList={social.friendsList}
            conversations={social.conversations}
            activeConvId={social.activeConvId}
            setActiveConvId={social.setActiveConvId}
            messages={social.messages}
            onSendMessage={social.sendMessage}
            onCreateGroupChat={social.createGroupChat}
          />
        )}

        {activeTab === 'profile' && (
          <ProfileView profile={profile} onUpdateAppearance={updateProfileAppearance} />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            profile={profile}
            privateAccount={privateAccount}
            currentCoords={currentCoords}
            onUpdateSettings={updateSettings}
            onToggleLocationSharing={setLocationSharing}
            onRequestLocation={requestLocation}
            onLogOut={logOut}
          />
        )}
      </main>

      {/* Android & Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[#090d17]/95 backdrop-blur border-t border-white/10 px-2 py-1.5 grid grid-cols-5 gap-1"
      >
        {mobileThumbItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.tab;
          return (
            <button
              key={item.tab}
              type="button"
              onClick={() => setActiveTab(item.tab)}
              className={`min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold relative transition-colors ${
                active ? 'text-cyan-300 bg-cyan-500/15' : 'text-slate-400'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
              {typeof item.badge === 'number' && item.badge > 0 && (
                <span className="absolute top-1 right-2.5 w-4 h-4 rounded-full bg-violet-500 text-[9px] font-bold text-white flex items-center justify-center">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
}

export default function App() {
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  return (
    <ErrorBoundary>
      {mapsQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}
      <AuthProfileProvider>
        <ArenaShell />
      </AuthProfileProvider>
    </ErrorBoundary>
  );
}
