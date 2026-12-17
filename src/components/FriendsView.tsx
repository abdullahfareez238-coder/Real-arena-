import React, { useState } from 'react';
import {
  Check,
  MessageSquare,
  Search,
  Swords,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { getAvatarOption } from '../lib/avatars.ts';
import type { FriendRequestDoc, PlayerProfile } from '../types/arena.ts';

interface Props {
  myProfile: PlayerProfile;
  friendsList: PlayerProfile[];
  incomingRequests: FriendRequestDoc[];
  outgoingRequests: FriendRequestDoc[];
  onlineUids: string[];
  onSearchPlayers: (q: string) => Promise<PlayerProfile[]>;
  onSendRequest: (target: PlayerProfile) => Promise<void>;
  onAcceptRequest: (req: FriendRequestDoc) => Promise<void>;
  onRejectRequest: (req: FriendRequestDoc) => Promise<void>;
  onRemoveFriend: (friendUid: string) => Promise<void>;
  onOpenChat: (friend: PlayerProfile) => Promise<void>;
  onInviteToPrivateRoom: (friend: PlayerProfile) => Promise<void>;
}

export function FriendsView({
  friendsList,
  incomingRequests,
  outgoingRequests,
  onlineUids,
  onSearchPlayers,
  onSendRequest,
  onAcceptRequest,
  onRejectRequest,
  onRemoveFriend,
  onOpenChat,
  onInviteToPrivateRoom,
}: Props) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PlayerProfile[]>([]);
  const [searching, setSearching] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearching(true);
    setActionMsg(null);
    try {
      const results = await onSearchPlayers(searchQuery);
      setSearchResults(results);
      if (results.length === 0) {
        setActionMsg('No players found matching that username.');
      }
    } finally {
      setSearching(false);
    }
  };

  const friendUidSet = new Set(friendsList.map((f) => f.uid));
  const pendingOutgoingSet = new Set(outgoingRequests.map((r) => r.toUid));

  const isPlayerOnline = (p: PlayerProfile) =>
    onlineUids.includes(p.uid) || p.onlineStatus === 'online' || p.onlineStatus === 'in_match';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-white">Squad & Friends</h2>
          <p className="text-sm text-slate-400">
            Search players by unique username, manage requests, and invite friends to private AR
            rooms.
          </p>
        </div>
        <div className="text-xs text-slate-400 tabular-nums">
          {friendsList.length} Friends · {incomingRequests.length} Pending Requests
        </div>
      </div>

      {/* Username Search */}
      <form
        onSubmit={handleSearch}
        className="rounded-2xl bg-[#0d121f] border border-white/10 p-4 space-y-3"
      >
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search operative username..."
              className="w-full min-h-[44px] rounded-xl bg-[#07090f] border border-white/15 pl-10 pr-4 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className="min-h-[44px] px-5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-sm whitespace-nowrap shrink-0 transition-colors"
          >
            {searching ? 'Searching...' : 'Find Player'}
          </button>
        </div>

        {actionMsg && <p className="text-xs text-cyan-300">{actionMsg}</p>}

        {searchResults.length > 0 && (
          <div className="divide-y divide-white/10 pt-2">
            {searchResults.map((p) => {
              const avatar = getAvatarOption(p.avatarId);
              const alreadyFriend = friendUidSet.has(p.uid);
              const alreadySent = pendingOutgoingSet.has(p.uid);
              return (
                <div key={p.uid} className="py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={p.photoUrl || avatar.imageUrl}
                      alt={p.username}
                      referrerPolicy="no-referrer"
                      className="w-10 h-10 rounded-xl object-cover bg-slate-800 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{p.username}</p>
                      <p className="text-xs text-slate-400 tabular-nums">
                        Level {p.level} · {isPlayerOnline(p) ? 'Online' : 'Offline'}
                      </p>
                    </div>
                  </div>

                  {alreadyFriend ? (
                    <span className="text-xs font-medium text-cyan-400 shrink-0">Connected</span>
                  ) : alreadySent ? (
                    <span className="text-xs font-medium text-slate-400 shrink-0">
                      Request Sent
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={async () => {
                        await onSendRequest(p);
                        setActionMsg(`Friend request sent to ${p.username}.`);
                      }}
                      className="min-h-[40px] px-3.5 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 text-violet-200 text-xs font-semibold flex items-center gap-1.5 shrink-0"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      Add Friend
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </form>

      {/* Incoming Friend Requests */}
      {incomingRequests.length > 0 && (
        <div className="rounded-2xl bg-[#0d121f] border border-violet-500/30 p-4 space-y-3">
          <h3 className="font-display text-sm font-bold text-violet-300">
            Incoming Friend Requests
          </h3>
          <div className="divide-y divide-white/10">
            {incomingRequests.map((req) => {
              const avatar = getAvatarOption(req.fromAvatarId);
              return (
                <div key={req.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={avatar.imageUrl}
                      alt={req.fromUsername}
                      referrerPolicy="no-referrer"
                      className="w-10 h-10 rounded-xl object-cover bg-slate-800 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">
                        {req.fromUsername}
                      </p>
                      <p className="text-xs text-slate-400">Wants to join your squad</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onAcceptRequest(req)}
                      aria-label={`Accept ${req.fromUsername}`}
                      className="min-h-[40px] px-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs flex items-center gap-1"
                    >
                      <Check className="w-4 h-4" />
                      Accept
                    </button>
                    <button
                      type="button"
                      onClick={() => onRejectRequest(req)}
                      aria-label={`Reject ${req.fromUsername}`}
                      className="min-h-[40px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs flex items-center gap-1"
                    >
                      <X className="w-4 h-4" />
                      Decline
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Friends Roster */}
      <div className="rounded-2xl bg-[#0d121f] border border-white/10 p-4 space-y-3">
        <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
          <Users className="w-4 h-4 text-cyan-400" />
          Roster
        </h3>

        {friendsList.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <p className="text-sm text-slate-300 font-medium">No squad members yet</p>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              Search a friend&apos;s username above to add them, message in real time, and launch
              private multiplayer AR rooms.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {friendsList.map((friend) => {
              const avatar = getAvatarOption(friend.avatarId);
              const online = isPlayerOnline(friend);
              return (
                <div
                  key={friend.uid}
                  className="rounded-xl bg-[#07090f] border border-white/10 p-3.5 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={friend.photoUrl || avatar.imageUrl}
                        alt={friend.username}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-xl object-cover bg-slate-800 shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white truncate">{friend.username}</p>
                        <p className="text-xs text-slate-400 tabular-nums">
                          Lvl {friend.level} · {online ? 'Online' : 'Offline'}
                          {friend.shareLocationWithFriends ? ' · GPS Shared' : ''}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveFriend(friend.uid)}
                      title="Remove friend"
                      aria-label={`Remove ${friend.username}`}
                      className="min-w-[40px] min-h-[40px] rounded-lg flex items-center justify-center text-slate-500 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                    >
                      <UserMinus className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenChat(friend)}
                      className="min-h-[40px] rounded-lg bg-slate-800/80 hover:bg-slate-800 text-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-cyan-400" />
                      Message
                    </button>
                    <button
                      type="button"
                      onClick={() => onInviteToPrivateRoom(friend)}
                      className="min-h-[40px] rounded-lg bg-gradient-to-r from-cyan-500/20 to-violet-500/20 hover:from-cyan-500/30 hover:to-violet-500/30 border border-cyan-400/30 text-cyan-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Swords className="w-3.5 h-3.5 text-violet-300" />
                      Invite Room
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
