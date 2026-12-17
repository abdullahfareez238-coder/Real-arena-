import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../lib/firebase.ts';
import type {
  ChatMessageDoc,
  ConversationDoc,
  FriendRequestDoc,
  FriendshipDoc,
  PlayerProfile,
} from '../types/arena.ts';

export function useSocialAndChat(myProfile: PlayerProfile | null, authReady: boolean) {
  const uid = myProfile?.uid || null;

  const [incomingRequests, setIncomingRequests] = useState<FriendRequestDoc[]>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<FriendRequestDoc[]>([]);
  const [friendships, setFriendships] = useState<FriendshipDoc[]>([]);
  const [friendProfiles, setFriendProfiles] = useState<Record<string, PlayerProfile>>({});
  const [conversations, setConversations] = useState<ConversationDoc[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageDoc[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  // Listen to incoming friend requests
  useEffect(() => {
    if (!authReady || !uid) {
      setIncomingRequests([]);
      return;
    }
    const q = query(
      collection(db, 'friendRequests'),
      where('toUid', '==', uid),
      limit(30)
    );
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as FriendRequestDoc))
          .filter((r) => r.status === 'pending');
        setIncomingRequests(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'friendRequests')
    );
  }, [authReady, uid]);

  // Listen to outgoing friend requests
  useEffect(() => {
    if (!authReady || !uid) {
      setOutgoingRequests([]);
      return;
    }
    const q = query(
      collection(db, 'friendRequests'),
      where('fromUid', '==', uid),
      limit(30)
    );
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as FriendRequestDoc))
          .filter((r) => r.status === 'pending');
        setOutgoingRequests(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'friendRequests')
    );
  }, [authReady, uid]);

  // Listen to accepted friendships
  useEffect(() => {
    if (!authReady || !uid) {
      setFriendships([]);
      return;
    }
    const q = query(
      collection(db, 'friendships'),
      where('participants', 'array-contains', uid),
      limit(50)
    );
    return onSnapshot(
      q,
      (snap) => {
        setFriendships(
          snap.docs.map((d) => ({ id: d.id, ...d.data() } as FriendshipDoc))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'friendships')
    );
  }, [authReady, uid]);

  // Subscribe to friend profiles (single batched snapshot per friend list, capped at 25)
  const friendUidsKey = useMemo(() => {
    if (!uid) return '';
    return friendships
      .map((f) => (f.uidA === uid ? f.uidB : f.uidA))
      .sort()
      .join(',');
  }, [friendships, uid]);

  useEffect(() => {
    if (!authReady || !uid || !friendUidsKey) {
      setFriendProfiles({});
      return;
    }
    const ids = friendUidsKey.split(',').filter(Boolean).slice(0, 25);
    const unsubs = ids.map((fid) =>
      onSnapshot(
        doc(db, 'players', fid),
        (snap) => {
          if (snap.exists()) {
            setFriendProfiles((prev) => ({
              ...prev,
              [fid]: snap.data() as PlayerProfile,
            }));
          }
        },
        (err) => handleFirestoreError(err, OperationType.GET, `players/${fid}`)
      )
    );
    return () => unsubs.forEach((u) => u());
  }, [authReady, uid, friendUidsKey]);

  // Listen to conversations
  useEffect(() => {
    if (!authReady || !uid) {
      setConversations([]);
      return;
    }
    const q = query(
      collection(db, 'conversations'),
      where('memberUids', 'array-contains', uid),
      limit(30)
    );
    return onSnapshot(
      q,
      (snap) => {
        const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() } as ConversationDoc));
        docs.sort((a, b) => {
          const ta = (a.updatedAt as { toMillis?: () => number })?.toMillis?.() || 0;
          const tb = (b.updatedAt as { toMillis?: () => number })?.toMillis?.() || 0;
          return tb - ta;
        });
        setConversations(docs);
        const unread = docs.filter(
          (c) => c.lastSenderUid && c.lastSenderUid !== uid && c.id !== activeConvId
        ).length;
        setUnreadCount(unread);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'conversations')
    );
  }, [authReady, uid, activeConvId]);

  // Listen to active conversation messages & mark delivered
  useEffect(() => {
    if (!authReady || !uid || !activeConvId) {
      setMessages([]);
      return;
    }
    const path = `conversations/${activeConvId}/messages`;
    const q = query(
      collection(db, 'conversations', activeConvId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(80)
    );
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as ChatMessageDoc));
        setMessages(list);

        // Mark newly received messages as delivered to current user
        for (const msg of list) {
          if (msg.senderUid !== uid && !(msg.deliveredTo || []).includes(uid)) {
            updateDoc(doc(db, 'conversations', activeConvId, 'messages', msg.id), {
              deliveredTo: arrayUnion(uid),
            }).catch(() => {
              // Ignore concurrent delivery ack
            });
          }
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, path)
    );
  }, [authReady, uid, activeConvId]);

  const searchPlayersByUsername = useCallback(
    async (searchText: string): Promise<PlayerProfile[]> => {
      if (!uid) return [];
      const clean = searchText.trim().toLowerCase();
      if (!clean) return [];
      try {
        const q = query(
          collection(db, 'players'),
          where('usernameLower', '>=', clean),
          where('usernameLower', '<=', `${clean}\uf8ff`),
          limit(12)
        );
        const snap = await getDocs(q);
        return snap.docs
          .map((d) => d.data() as PlayerProfile)
          .filter((p) => p.uid !== uid);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'players');
      }
    },
    [uid]
  );

  const sendFriendRequest = useCallback(
    async (target: PlayerProfile) => {
      if (!myProfile) return;
      const requestId = `${myProfile.uid}_${target.uid}`;
      const path = `friendRequests/${requestId}`;
      try {
        await setDoc(doc(db, 'friendRequests', requestId), {
          fromUid: myProfile.uid,
          toUid: target.uid,
          fromUsername: myProfile.username,
          toUsername: target.username,
          fromAvatarId: myProfile.avatarId,
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    },
    [myProfile]
  );

  const acceptFriendRequest = useCallback(
    async (req: FriendRequestDoc) => {
      if (!myProfile) return;
      const [uidA, uidB] =
        req.fromUid < req.toUid ? [req.fromUid, req.toUid] : [req.toUid, req.fromUid];
      const pairId = `${uidA}_${uidB}`;

      const batch = writeBatch(db);
      batch.update(doc(db, 'friendRequests', req.id), {
        status: 'accepted',
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'friendships', pairId), {
        participants: [uidA, uidB],
        uidA,
        uidB,
        createdBy: myProfile.uid,
        requestId: req.id,
        createdAt: serverTimestamp(),
      });

      const merged = new Set(myProfile.achievements || []);
      merged.add('squad_connected');
      batch.update(doc(db, 'players', myProfile.uid), {
        achievements: Array.from(merged).slice(0, 24),
        updatedAt: serverTimestamp(),
      });

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `friendships/${pairId}`);
      }
    },
    [myProfile]
  );

  const rejectFriendRequest = useCallback(async (req: FriendRequestDoc) => {
    try {
      await updateDoc(doc(db, 'friendRequests', req.id), {
        status: 'rejected',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `friendRequests/${req.id}`);
    }
  }, []);

  const removeFriend = useCallback(
    async (friendUid: string) => {
      if (!uid) return;
      const [uidA, uidB] = uid < friendUid ? [uid, friendUid] : [friendUid, uid];
      const pairId = `${uidA}_${uidB}`;
      try {
        await deleteDoc(doc(db, 'friendships', pairId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `friendships/${pairId}`);
      }
    },
    [uid]
  );

  const openOrCreateDirectChat = useCallback(
    async (friend: PlayerProfile): Promise<string | null> => {
      if (!myProfile) return null;
      const [uidA, uidB] =
        myProfile.uid < friend.uid
          ? [myProfile.uid, friend.uid]
          : [friend.uid, myProfile.uid];
      const convId = `dm_${uidA}_${uidB}`;
      const existing = conversations.find((c) => c.id === convId);
      if (existing) {
        setActiveConvId(convId);
        return convId;
      }

      try {
        await setDoc(doc(db, 'conversations', convId), {
          type: 'direct',
          title: `${myProfile.username} & ${friend.username}`.slice(0, 60),
          createdBy: myProfile.uid,
          memberUids: [uidA, uidB],
          lastMessageText: '',
          lastSenderUid: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setActiveConvId(convId);
        return convId;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `conversations/${convId}`);
      }
    },
    [conversations, myProfile]
  );

  const createGroupChat = useCallback(
    async (title: string, friendUids: string[]): Promise<string | null> => {
      if (!myProfile) return null;
      const memberUids = Array.from(new Set([myProfile.uid, ...friendUids])).slice(0, 20);
      if (memberUids.length < 2) {
        throw new Error('Select at least 1 friend to create a squad group chat.');
      }
      const convId = `grp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      try {
        await setDoc(doc(db, 'conversations', convId), {
          type: 'group',
          title: (title.trim() || 'Squad Channel').slice(0, 60),
          createdBy: myProfile.uid,
          memberUids,
          lastMessageText: 'Squad channel initialized',
          lastSenderUid: myProfile.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setActiveConvId(convId);
        return convId;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `conversations/${convId}`);
      }
    },
    [myProfile]
  );

  const sendMessage = useCallback(
    async (convId: string, text: string) => {
      if (!myProfile) return;
      const clean = text.trim().slice(0, 1000);
      if (!clean) return;

      try {
        await addDoc(collection(db, 'conversations', convId, 'messages'), {
          senderUid: myProfile.uid,
          senderUsername: myProfile.username,
          text: clean,
          deliveredTo: [myProfile.uid],
          createdAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'conversations', convId), {
          lastMessageText: clean.slice(0, 200),
          lastSenderUid: myProfile.uid,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `conversations/${convId}/messages`);
      }
    },
    [myProfile]
  );

  const friendsList = useMemo(() => {
    if (!uid) return [];
    return friendships
      .map((f) => {
        const fid = f.uidA === uid ? f.uidB : f.uidA;
        return friendProfiles[fid];
      })
      .filter((p): p is PlayerProfile => Boolean(p));
  }, [friendProfiles, friendships, uid]);

  return {
    friendsList,
    incomingRequests,
    outgoingRequests,
    conversations,
    activeConvId,
    setActiveConvId,
    messages,
    unreadCount,
    searchPlayersByUsername,
    sendFriendRequest,
    acceptFriendRequest,
    rejectFriendRequest,
    removeFriend,
    openOrCreateDirectChat,
    createGroupChat,
    sendMessage,
  };
}
