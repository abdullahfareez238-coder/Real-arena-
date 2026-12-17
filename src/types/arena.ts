export type AvatarId = 'striker' | 'phantom' | 'titan' | 'vanguard';

export type OnlineStatus = 'online' | 'in_match' | 'offline';

export type GameMode =
  | 'capture_marker'
  | 'virtual_tag'
  | 'energy_rush'
  | 'team_territory';

export type TeamId = 'alpha' | 'omega';

export type MissionCategory =
  | 'find_object'
  | 'gps_checkpoint'
  | 'collect_energy'
  | 'timed_challenge'
  | 'hidden_ar'
  | 'territory';

export interface PlayerProfile {
  uid: string;
  username: string;
  usernameLower: string;
  displayName: string;
  avatarId: AvatarId;
  photoUrl?: string;
  level: number;
  xp: number;
  energyPoints: number;
  matchesPlayed: number;
  matchesWon: number;
  missionsCompleted: number;
  tagsScored: number;
  markersCaptured: number;
  achievements: string[];
  onlineStatus: OnlineStatus;
  shareLocationWithFriends: boolean;
  approximateLat: number | null;
  approximateLng: number | null;
  lastSeenAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PlayerPrivateAccount {
  uid: string;
  email: string;
  soundEffects: boolean;
  haptics: boolean;
  arQuality: 'high' | 'balanced';
  locationConsent: boolean;
  cameraConsent: boolean;
  updatedAt?: unknown;
}

export interface FriendRequestDoc {
  id: string;
  fromUid: string;
  toUid: string;
  fromUsername: string;
  toUsername: string;
  fromAvatarId: AvatarId;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FriendshipDoc {
  id: string;
  participants: string[];
  uidA: string;
  uidB: string;
  createdBy: string;
  requestId: string;
  createdAt?: unknown;
}

export interface ConversationDoc {
  id: string;
  type: 'direct' | 'group';
  title: string;
  createdBy: string;
  memberUids: string[];
  lastMessageText: string;
  lastSenderUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatMessageDoc {
  id: string;
  senderUid: string;
  senderUsername: string;
  text: string;
  deliveredTo: string[];
  createdAt?: unknown;
}

export interface ArenaZoneDoc {
  id: string;
  name: string;
  zoneType: 'zone' | 'capture_point' | 'energy_field' | 'checkpoint';
  lat: number;
  lng: number;
  radiusMeters: number;
  visibility: 'public' | 'private';
  createdBy: string;
  creatorUsername: string;
  rewardXp: number;
  createdAt?: unknown;
}

export interface MultiplayerRoomDoc {
  id: string;
  roomCode: string;
  hostUid: string;
  hostUsername: string;
  name: string;
  mode: GameMode;
  isPrivate: boolean;
  status: 'lobby' | 'active' | 'finished';
  maxPlayers: number;
  memberUids: string[];
  invitedUids: string[];
  centerLat: number;
  centerLng: number;
  radiusMeters: number;
  roundDurationSec: number;
  winner: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MissionCompletionDoc {
  id: string;
  uid: string;
  missionKey: string;
  title: string;
  category: MissionCategory;
  xpEarned: number;
  energyEarned: number;
  completedAt?: unknown;
}

export interface MissionDefinition {
  key: string;
  title: string;
  category: MissionCategory;
  description: string;
  objectiveLabel: string;
  targetCount: number;
  xpReward: number;
  energyReward: number;
  distanceOffsetMeters: number;
  bearingDeg: number;
}

export interface LiveRoomPlayer {
  uid: string;
  username: string;
  avatarId: AvatarId;
  team: TeamId;
  score: number;
  energyCollected: number;
  tagsScored: number;
  markersCaptured: number;
  lat: number;
  lng: number;
  arenaX: number;
  arenaZ: number;
  heading: number;
  shieldUntil: number;
  voiceEnabled: boolean;
  connected: boolean;
}

export interface VirtualNode {
  id: string;
  kind: 'energy_orb' | 'capture_marker' | 'hidden_relic' | 'territory_beacon';
  label: string;
  lat: number;
  lng: number;
  arenaX: number;
  arenaY: number;
  arenaZ: number;
  ownerTeam: TeamId | null;
  ownerUid: string | null;
  active: boolean;
  respawnAt: number;
  points: number;
}

export interface LiveRoomSnapshot {
  roomId: string;
  roomCode: string;
  name: string;
  hostUid: string;
  mode: GameMode;
  isPrivate: boolean;
  status: 'lobby' | 'active' | 'finished';
  centerLat: number;
  centerLng: number;
  radiusMeters: number;
  roundDurationSec: number;
  remainingSec: number;
  alphaScore: number;
  omegaScore: number;
  winnerText: string;
  players: LiveRoomPlayer[];
  nodes: VirtualNode[];
  recentEvents: Array<{
    id: string;
    text: string;
    timestamp: number;
    actorUid?: string;
  }>;
}
