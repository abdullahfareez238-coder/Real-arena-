import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  GoogleAuthProvider,
  User,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { computeLevelFromXp } from '../lib/avatars.ts';
import {
  OperationType,
  auth,
  db,
  firebaseProjectId,
  handleFirestoreError,
} from '../lib/firebase.ts';
import { roundApproximateCoord } from '../lib/geo.ts';
import type { AvatarId, OnlineStatus, PlayerPrivateAccount, PlayerProfile } from '../types/arena.ts';

interface AuthContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  profile: PlayerProfile | null;
  privateAccount: PlayerPrivateAccount | null;
  profileLoading: boolean;
  authError: string | null;
  needsEmailVerification: boolean;
  clearAuthError: () => void;
  signUpWithEmail: (email: string, password: string) => Promise<void>;
  logInWithEmail: (email: string, password: string) => Promise<void>;
  logInWithGoogle: () => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  refreshAuthUser: () => Promise<void>;
  logOut: () => Promise<void>;
  claimUsernameAndCreateProfile: (params: {
    username: string;
    displayName: string;
    avatarId: AvatarId;
  }) => Promise<void>;
  updateProfileAppearance: (params: {
    displayName: string;
    avatarId: AvatarId;
    photoUrl?: string;
  }) => Promise<void>;
  updateSettings: (
    patch: Partial<
      Pick<
        PlayerPrivateAccount,
        'soundEffects' | 'haptics' | 'arQuality' | 'locationConsent' | 'cameraConsent'
      >
    >
  ) => Promise<void>;
  setLocationSharing: (enabled: boolean, lat?: number, lng?: number) => Promise<void>;
  setOnlineStatus: (status: OnlineStatus) => Promise<void>;
  awardPlayerStats: (delta: {
    xp?: number;
    energyPoints?: number;
    matchesPlayed?: number;
    matchesWon?: number;
    missionsCompleted?: number;
    tagsScored?: number;
    markersCaptured?: number;
    unlockAchievements?: string[];
  }) => Promise<void>;
}

const AuthProfileContext = createContext<AuthContextValue | null>(null);

function friendlyAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  const message = err instanceof Error ? err.message : String(err);

  if (code === 'auth/operation-not-allowed') {
    return `Email/Password sign-in is not yet enabled in Firebase Console for project "${firebaseProjectId}". Enable Email/Password under Authentication → Sign-in method, or use Google Sign-In below.`;
  }
  if (code === 'auth/email-already-in-use') {
    return 'An account with this email already exists. Try logging in instead.';
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
    return 'Invalid email or password. Please check your credentials and try again.';
  }
  if (code === 'auth/user-not-found') {
    return 'No account found for that email address.';
  }
  if (code === 'auth/weak-password') {
    return 'Password must be at least 6 characters long.';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'Sign-in popup was closed before completing authentication.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This preview domain is being authorized. Please try again or check Firebase Auth authorized domains.';
  }
  return message;
}

export function AuthProfileProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const [privateAccount, setPrivateAccount] = useState<PlayerPrivateAccount | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setProfile(null);
        setPrivateAccount(null);
        setProfileLoading(false);
      }
    });
    return unsub;
  }, []);

  const uid = firebaseUser?.uid || null;
  const emailVerified = Boolean(firebaseUser?.emailVerified);

  useEffect(() => {
    if (!authReady || !uid) return;
    setProfileLoading(true);

    const profilePath = `players/${uid}`;
    const unsubProfile = onSnapshot(
      doc(db, 'players', uid),
      (snap) => {
        if (snap.exists()) {
          setProfile(snap.data() as PlayerProfile);
        } else {
          setProfile(null);
        }
        setProfileLoading(false);
      },
      (err) => {
        setProfileLoading(false);
        handleFirestoreError(err, OperationType.GET, profilePath);
      }
    );

    const privatePath = `players/${uid}/private/account`;
    const unsubPrivate = onSnapshot(
      doc(db, 'players', uid, 'private', 'account'),
      (snap) => {
        if (snap.exists()) {
          setPrivateAccount(snap.data() as PlayerPrivateAccount);
        } else {
          setPrivateAccount(null);
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, privatePath);
      }
    );

    return () => {
      unsubProfile();
      unsubPrivate();
    };
  }, [authReady, uid, emailVerified]);

  // Mark online on active mount when profile exists
  useEffect(() => {
    if (!uid || !emailVerified || !profile) return;
    if (profile.onlineStatus === 'offline') {
      updateDoc(doc(db, 'players', uid), {
        onlineStatus: 'online',
        lastSeenAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {
        // Non-blocking heartbeat
      });
    }
  }, [uid, emailVerified, profile?.uid]);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const signUpWithEmail = useCallback(async (email: string, password: string) => {
    setAuthError(null);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      if (cred.user && !cred.user.emailVerified) {
        await sendEmailVerification(cred.user);
      }
    } catch (err) {
      setAuthError(friendlyAuthError(err));
      throw err;
    }
  }, []);

  const logInWithEmail = useCallback(async (email: string, password: string) => {
    setAuthError(null);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err) {
      setAuthError(friendlyAuthError(err));
      throw err;
    }
  }, []);

  const logInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
    } catch (err) {
      setAuthError(friendlyAuthError(err));
      throw err;
    }
  }, []);

  const resendVerificationEmail = useCallback(async () => {
    if (!auth.currentUser) return;
    setAuthError(null);
    try {
      await sendEmailVerification(auth.currentUser);
    } catch (err) {
      setAuthError(friendlyAuthError(err));
    }
  }, []);

  const refreshAuthUser = useCallback(async () => {
    if (!auth.currentUser) return;
    await auth.currentUser.reload();
    setFirebaseUser({ ...auth.currentUser } as User);
  }, []);

  const logOut = useCallback(async () => {
    if (auth.currentUser && profile) {
      try {
        await updateDoc(doc(db, 'players', auth.currentUser.uid), {
          onlineStatus: 'offline',
          lastSeenAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Proceed with sign out even if status update fails
      }
    }
    await signOut(auth);
  }, [profile]);

  const claimUsernameAndCreateProfile = useCallback(
    async ({
      username,
      displayName,
      avatarId,
    }: {
      username: string;
      displayName: string;
      avatarId: AvatarId;
    }) => {
      const current = auth.currentUser;
      if (!current) throw new Error('Not authenticated.');
      const trimmedUsername = username.trim();
      const usernameLower = trimmedUsername.toLowerCase();
      if (!/^[a-zA-Z0-9_]{3,20}$/.test(trimmedUsername)) {
        throw new Error('Username must be 3-20 characters using letters, numbers, or underscores.');
      }

      const usernameDocRef = doc(db, 'usernames', usernameLower);
      try {
        const existingClaim = await getDoc(usernameDocRef);
        if (existingClaim.exists()) {
          throw new Error('That username is already claimed by another operative.');
        }
      } catch (err) {
        if (err instanceof Error && err.message.includes('already claimed')) {
          throw err;
        }
        handleFirestoreError(err, OperationType.GET, `usernames/${usernameLower}`);
      }

      const batch = writeBatch(db);
      batch.set(usernameDocRef, {
        uid: current.uid,
        username: trimmedUsername,
        createdAt: serverTimestamp(),
      });

      const playerRef = doc(db, 'players', current.uid);
      batch.set(playerRef, {
        uid: current.uid,
        username: trimmedUsername,
        usernameLower,
        displayName: (displayName.trim() || trimmedUsername).slice(0, 40),
        avatarId,
        photoUrl: (current.photoURL || '').slice(0, 500),
        level: 1,
        xp: 0,
        energyPoints: 50,
        matchesPlayed: 0,
        matchesWon: 0,
        missionsCompleted: 0,
        tagsScored: 0,
        markersCaptured: 0,
        achievements: ['first_deploy'],
        onlineStatus: 'online',
        shareLocationWithFriends: false,
        approximateLat: null,
        approximateLng: null,
        lastSeenAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const privateRef = doc(db, 'players', current.uid, 'private', 'account');
      batch.set(privateRef, {
        uid: current.uid,
        email: (current.email || 'operative@realarena.app').slice(0, 160),
        soundEffects: true,
        haptics: true,
        arQuality: 'high',
        locationConsent: false,
        cameraConsent: false,
        updatedAt: serverTimestamp(),
      });

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `players/${current.uid}`);
      }
    },
    []
  );

  const updateProfileAppearance = useCallback(
    async ({
      displayName,
      avatarId,
      photoUrl,
    }: {
      displayName: string;
      avatarId: AvatarId;
      photoUrl?: string;
    }) => {
      const current = auth.currentUser;
      if (!current) return;
      const path = `players/${current.uid}`;
      try {
        await updateDoc(doc(db, 'players', current.uid), {
          displayName: displayName.trim().slice(0, 40) || profile?.username || 'Operative',
          avatarId,
          photoUrl: (photoUrl ?? profile?.photoUrl ?? '').slice(0, 500),
          lastSeenAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [profile?.photoUrl, profile?.username]
  );

  const updateSettings = useCallback(
    async (
      patch: Partial<
        Pick<
          PlayerPrivateAccount,
          'soundEffects' | 'haptics' | 'arQuality' | 'locationConsent' | 'cameraConsent'
        >
      >
    ) => {
      const current = auth.currentUser;
      if (!current) return;
      const path = `players/${current.uid}/private/account`;
      try {
        await updateDoc(doc(db, 'players', current.uid, 'private', 'account'), {
          ...patch,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    []
  );

  const setLocationSharing = useCallback(
    async (enabled: boolean, lat?: number, lng?: number) => {
      const current = auth.currentUser;
      if (!current) return;
      const path = `players/${current.uid}`;
      try {
        await updateDoc(doc(db, 'players', current.uid), {
          shareLocationWithFriends: enabled,
          approximateLat:
            enabled && typeof lat === 'number' ? roundApproximateCoord(lat) : null,
          approximateLng:
            enabled && typeof lng === 'number' ? roundApproximateCoord(lng) : null,
          lastSeenAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    []
  );

  const setOnlineStatus = useCallback(async (status: OnlineStatus) => {
    const current = auth.currentUser;
    if (!current) return;
    const path = `players/${current.uid}`;
    try {
      await updateDoc(doc(db, 'players', current.uid), {
        onlineStatus: status,
        lastSeenAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  }, []);

  const awardPlayerStats = useCallback(
    async (delta: {
      xp?: number;
      energyPoints?: number;
      matchesPlayed?: number;
      matchesWon?: number;
      missionsCompleted?: number;
      tagsScored?: number;
      markersCaptured?: number;
      unlockAchievements?: string[];
    }) => {
      const current = auth.currentUser;
      if (!current || !profile) return;

      const nextXp = Math.max(0, profile.xp + (delta.xp || 0));
      const nextLevel = computeLevelFromXp(nextXp);
      const nextEnergy = Math.max(0, profile.energyPoints + (delta.energyPoints || 0));
      const nextMatches = Math.max(0, profile.matchesPlayed + (delta.matchesPlayed || 0));
      const nextWins = Math.max(0, profile.matchesWon + (delta.matchesWon || 0));
      const nextMissions = Math.max(0, profile.missionsCompleted + (delta.missionsCompleted || 0));
      const nextTags = Math.max(0, profile.tagsScored + (delta.tagsScored || 0));
      const nextCaptures = Math.max(0, profile.markersCaptured + (delta.markersCaptured || 0));

      const mergedAchievements = new Set<string>(profile.achievements || []);
      if (nextEnergy >= 100) mergedAchievements.add('energy_collector');
      if (nextCaptures >= 1) mergedAchievements.add('first_capture');
      if (nextTags >= 1) mergedAchievements.add('virtual_tagger');
      if (nextMissions >= 3) mergedAchievements.add('mission_runner');
      for (const a of delta.unlockAchievements || []) {
        mergedAchievements.add(a);
      }

      const path = `players/${current.uid}`;
      try {
        await updateDoc(doc(db, 'players', current.uid), {
          xp: nextXp,
          level: nextLevel,
          energyPoints: nextEnergy,
          matchesPlayed: nextMatches,
          matchesWon: nextWins,
          missionsCompleted: nextMissions,
          tagsScored: nextTags,
          markersCaptured: nextCaptures,
          achievements: Array.from(mergedAchievements).slice(0, 24),
          lastSeenAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [profile]
  );

  const needsEmailVerification = Boolean(firebaseUser && !firebaseUser.emailVerified);

  return (
    <AuthProfileContext.Provider
      value={{
        authReady,
        firebaseUser,
        profile,
        privateAccount,
        profileLoading,
        authError,
        needsEmailVerification,
        clearAuthError,
        signUpWithEmail,
        logInWithEmail,
        logInWithGoogle,
        resendVerificationEmail,
        refreshAuthUser,
        logOut,
        claimUsernameAndCreateProfile,
        updateProfileAppearance,
        updateSettings,
        setLocationSharing,
        setOnlineStatus,
        awardPlayerStats,
      }}
    >
      {children}
    </AuthProfileContext.Provider>
  );
}

export function useAuthProfile() {
  const ctx = useContext(AuthProfileContext);
  if (!ctx) throw new Error('useAuthProfile must be used inside AuthProfileProvider');
  return ctx;
}
