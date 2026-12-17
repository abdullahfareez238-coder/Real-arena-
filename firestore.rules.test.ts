/**
 * Dirty Dozen Security Verification Specification Runner
 * Verifies that all 12 adversarial payloads fail against firestore.rules
 * when executed against the Firebase Emulator Suite.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  collectionPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  actorUid: string | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated profile create',
    collectionPath: 'players/u1',
    operation: 'create',
    actorUid: null,
    payload: { uid: 'u1', username: 'rogue' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Identity spoofing on player profile',
    collectionPath: 'players/u2',
    operation: 'create',
    actorUid: 'u1',
    payload: { uid: 'u2', username: 'spoofed' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Ghost field shadow update',
    collectionPath: 'players/u1',
    operation: 'update',
    actorUid: 'u1',
    payload: { displayName: 'Neo', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Cross-user PII read on private account doc',
    collectionPath: 'players/u1/private/account',
    operation: 'get',
    actorUid: 'u2',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Username hijack attempt',
    collectionPath: 'usernames/taken_user',
    operation: 'update',
    actorUid: 'u2',
    payload: { uid: 'u2', username: 'taken_user' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Storing coordinates when location consent is false',
    collectionPath: 'players/u1',
    operation: 'update',
    actorUid: 'u1',
    payload: { shareLocationWithFriends: false, approximateLat: 37.77, approximateLng: -122.41 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Spoofed friend request sender',
    collectionPath: 'friendRequests/u2_u3',
    operation: 'create',
    actorUid: 'u1',
    payload: { fromUid: 'u2', toUid: 'u3', status: 'pending' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Sender self-accepting outgoing friend request',
    collectionPath: 'friendRequests/u1_u2',
    operation: 'update',
    actorUid: 'u1',
    payload: { status: 'accepted' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Unauthorized friendship creation without accepted request',
    collectionPath: 'friendships/u1_u2',
    operation: 'create',
    actorUid: 'u1',
    payload: { participants: ['u1', 'u2'], uidA: 'u1', uidB: 'u2' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Non-member message injection',
    collectionPath: 'conversations/c1/messages/m1',
    operation: 'create',
    actorUid: 'u3',
    payload: { senderUid: 'u3', text: 'intrusion' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Terminal room state mutation after finished',
    collectionPath: 'rooms/r1',
    operation: 'update',
    actorUid: 'host1',
    payload: { status: 'active', winner: 'hacker' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Oversized ID / string resource poisoning',
    collectionPath: `arenaZones/${'a'.repeat(300)}`,
    operation: 'create',
    actorUid: 'u1',
    payload: { name: 'Poison Zone' },
    expected: 'PERMISSION_DENIED',
  },
];
