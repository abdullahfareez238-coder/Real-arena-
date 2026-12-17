# REAL ARENA — Firestore Security Specification

## 1. Data Invariants
1. **Identity & PII Isolation**: `players/{uid}` stores only public arena profile fields (`username`, `avatarId`, `level`, `xp`, `onlineStatus`, and consented `approximateLat`/`approximateLng` when `shareLocationWithFriends == true`). Email and private consent preferences reside strictly under `players/{uid}/private/account`, accessible only to `request.auth.uid == uid`.
2. **Global Username Uniqueness**: `usernames/{usernameLower}` binds a lowercase handle to a single immutable `uid` (`== request.auth.uid`). Once claimed, another player cannot overwrite or hijack it.
3. **Friend Request & Friendship Integrity**: `friendRequests/{requestId}` can only be created by `fromUid == request.auth.uid` with initial `status == 'pending'`. Only `toUid` can transition `pending` -> `accepted` or `rejected`. `friendships/{pairId}` can only be created by a participant when the linked `friendRequest` is `accepted` (or atomically in the same batch via `getAfter()`).
4. **Conversation & Message Membership Gate**: `conversations/{convId}` requires `request.auth.uid in memberUids` (bounded `<= 20`). Messages under `conversations/{convId}/messages/{messageId}` fetch the parent conversation with `get()` and deny non-members.
5. **Arena Zone & Room Authority**: `arenaZones/{zoneId}` and `rooms/{roomId}` enforce `createdBy == request.auth.uid` / `hostUid == request.auth.uid`, bounded arrays (`memberUids.size() <= 16`, `invitedUids.size() <= 20`), and terminal state locking once `status == 'finished'`.
6. **Temporal Integrity**: All `createdAt` and `updatedAt` timestamps must equal `request.time`; `createdAt` and ownership fields are immutable on update.
7. **Location Privacy Invariant**: When `shareLocationWithFriends == false`, `approximateLat` and `approximateLng` must both be `null`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Profile Create**: `{ uid: "u1", username: "hacker" }` with `auth == null` -> `PERMISSION_DENIED`.
2. **Identity Spoofing on Player Profile**: Signed in as `u1`, attempt `create` on `players/u2` or with `{ uid: "u2" }` -> `PERMISSION_DENIED`.
3. **Ghost Field / Shadow Update**: Update `players/u1` with `{ displayName: "Neo", isAdmin: true }` -> `PERMISSION_DENIED` (`hasOnly` rejects ghost key).
4. **PII Leak Attempt**: Signed in as `u2`, attempt `get` on `players/u1/private/account` -> `PERMISSION_DENIED`.
5. **Username Hijack**: Signed in as `u2`, attempt `create` or `update` on `usernames/u1name` -> `PERMISSION_DENIED`.
6. **Fake Location While Consent Disabled**: Update `players/u1` with `{ shareLocationWithFriends: false, approximateLat: 37.77, approximateLng: -122.41 }` -> `PERMISSION_DENIED`.
7. **Spoofed Friend Request Sender**: Signed in as `u1`, create `friendRequests/u2_u3` with `{ fromUid: "u2", toUid: "u3" }` -> `PERMISSION_DENIED`.
8. **Self-Accepting Outgoing Friend Request**: Signed in as `u1` (`fromUid`), update `friendRequests/u1_u2` to `{ status: "accepted" }` -> `PERMISSION_DENIED`.
9. **Unauthorized Friendship Injection**: Signed in as `u1`, create `friendships/u1_u2` without an accepted `friendRequests` doc -> `PERMISSION_DENIED`.
10. **Non-Member Chat Snooping / Injection**: Signed in as `u3` (not in `memberUids`), read or write `conversations/c1/messages/m1` -> `PERMISSION_DENIED`.
11. **Terminal Room Tampering**: Update `rooms/r1` where `existing().status == "finished"` -> `PERMISSION_DENIED`.
12. **Resource Poisoning (1MB ID / Oversized String)**: Create `arenaZones/{1500-char-id}` or `message.text` > 1000 chars -> `PERMISSION_DENIED`.
