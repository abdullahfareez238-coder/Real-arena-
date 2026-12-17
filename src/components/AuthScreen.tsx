import React, { useState } from 'react';
import { Eye, EyeOff, Lock, Mail, RefreshCw, ShieldCheck, UserCheck, UserPlus } from 'lucide-react';
import { useAuthProfile } from '../hooks/useAuthProfile.tsx';
import { AVATAR_OPTIONS, HERO_ARENA_IMAGE } from '../lib/avatars.ts';
import type { AvatarId } from '../types/arena.ts';

export function AuthScreen() {
  const {
    firebaseUser,
    needsEmailVerification,
    authError,
    clearAuthError,
    signUpWithEmail,
    logInWithEmail,
    logInWithGoogle,
    resendVerificationEmail,
    refreshAuthUser,
    logOut,
    claimUsernameAndCreateProfile,
  } = useAuthProfile();

  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [verifyFeedback, setVerifyFeedback] = useState<string | null>(null);

  // Onboarding state (when signed in & verified, claiming unique username + avatar)
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [avatarId, setAvatarId] = useState<AvatarId>('striker');
  const [onboardingError, setOnboardingError] = useState<string | null>(null);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAuthError();
    setSubmitting(true);
    try {
      if (mode === 'signup') {
        await signUpWithEmail(email, password);
      } else {
        await logInWithEmail(email, password);
      }
    } catch {
      // Error surfaced via authError
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    clearAuthError();
    setSubmitting(true);
    try {
      await logInWithGoogle();
    } catch {
      // Error surfaced via authError
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setOnboardingError(null);
    setSubmitting(true);
    try {
      await claimUsernameAndCreateProfile({
        username,
        displayName,
        avatarId,
      });
    } catch (err) {
      setOnboardingError(err instanceof Error ? err.message : 'Unable to create operative profile.');
    } finally {
      setSubmitting(false);
    }
  };

  // Screen A: Email verification required for new email/password signups
  if (firebaseUser && needsEmailVerification) {
    return (
      <div className="min-h-screen bg-[#07090f] text-slate-100 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl bg-[#0d121f] border border-cyan-500/25 p-6 space-y-5 shadow-2xl">
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-cyan-400">Account Verification</p>
            <h1 className="font-display text-2xl font-bold tracking-tight text-white">
              Verify Your Email
            </h1>
            <p className="text-sm text-slate-400 leading-relaxed">
              A verification link was sent to{' '}
              <span className="text-slate-200 font-medium">{firebaseUser.email}</span>. Open your
              inbox, click the verification link, and tap refresh below.
            </p>
          </div>

          {verifyFeedback && (
            <div className="rounded-xl bg-cyan-500/10 border border-cyan-500/25 px-4 py-3 text-xs text-cyan-200">
              {verifyFeedback}
            </div>
          )}

          {authError && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-300">
              {authError}
            </div>
          )}

          <div className="space-y-3">
            <button
              type="button"
              onClick={async () => {
                setVerifyFeedback(null);
                await refreshAuthUser();
                setVerifyFeedback('Checked account status. If you just verified, wait a moment and tap again.');
              }}
              className="w-full min-h-[46px] rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              I Verified My Email
            </button>

            <button
              type="button"
              onClick={async () => {
                await resendVerificationEmail();
                setVerifyFeedback('Verification email resent.');
              }}
              className="w-full min-h-[44px] rounded-xl bg-slate-800/80 hover:bg-slate-800 border border-white/10 text-slate-200 font-medium text-sm transition-colors"
            >
              Resend Verification Link
            </button>

            <button
              type="button"
              onClick={logOut}
              className="w-full min-h-[44px] rounded-xl text-slate-400 hover:text-slate-200 text-sm font-medium transition-colors"
            >
              Sign Out & Use Another Account
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Screen B: Unique Username & 3D Avatar Onboarding
  if (firebaseUser && !needsEmailVerification) {
    return (
      <div className="min-h-screen bg-[#07090f] text-slate-100 flex items-center justify-center p-4">
        <form
          onSubmit={handleCreateProfile}
          className="w-full max-w-lg rounded-2xl bg-[#0d121f] border border-white/10 p-6 space-y-6 shadow-2xl"
        >
          <div className="space-y-1">
            <p className="text-xs font-medium text-cyan-400">Operative Registration</p>
            <h1 className="font-display text-2xl font-bold text-white">
              Claim Your Arena Identity
            </h1>
            <p className="text-sm text-slate-400">
              Choose a unique username across all devices and select your starter AR rig.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">Unique Username</span>
              <input
                type="text"
                required
                minLength={3}
                maxLength={20}
                pattern="^[a-zA-Z0-9_]{3,20}$"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. NovaStrike_99"
                className="w-full min-h-[44px] rounded-xl bg-[#07090f] border border-white/15 px-3.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">Display Name</span>
              <input
                type="text"
                required
                maxLength={40}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Nova"
                className="w-full min-h-[44px] rounded-xl bg-[#07090f] border border-white/15 px-3.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />
            </label>
          </div>

          <div className="space-y-2.5">
            <span className="text-xs font-medium text-slate-300">Select 3D Operative Avatar</span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {AVATAR_OPTIONS.map((opt) => {
                const selected = avatarId === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setAvatarId(opt.id)}
                    className={`rounded-xl p-2 text-left border transition-all ${
                      selected
                        ? 'bg-cyan-500/15 border-cyan-400'
                        : 'bg-[#07090f] border-white/10 hover:border-white/25'
                    }`}
                  >
                    <div className="aspect-square w-full rounded-lg overflow-hidden bg-slate-900 mb-2">
                      <img
                        src={opt.imageUrl}
                        alt={opt.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <p className="text-xs font-semibold text-white truncate">{opt.name}</p>
                    <p className="text-[11px] text-slate-400 truncate">{opt.role}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {onboardingError && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-300">
              {onboardingError}
            </div>
          )}

          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 min-h-[46px] rounded-xl bg-gradient-to-r from-cyan-500 to-violet-500 hover:from-cyan-400 hover:to-violet-400 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 transition-all disabled:opacity-50"
            >
              <UserCheck className="w-4 h-4" />
              {submitting ? 'Claiming Identity...' : 'Enter REAL ARENA'}
            </button>
            <button
              type="button"
              onClick={logOut}
              className="min-h-[46px] px-4 rounded-xl border border-white/10 text-slate-300 hover:bg-white/5 text-sm font-medium"
            >
              Sign Out
            </button>
          </div>
        </form>
      </div>
    );
  }

  // Screen C: Sign In / Sign Up Landing
  return (
    <div className="min-h-screen bg-[#07090f] text-slate-100 grid lg:grid-cols-2">
      <div className="relative hidden lg:flex flex-col justify-between p-10 overflow-hidden border-r border-white/10">
        <img
          src={HERO_ARENA_IMAGE}
          alt="REAL ARENA night tactical plaza"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-55"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#07090f] via-[#07090f]/60 to-[#07090f]/40" />

        <div className="relative z-10">
          <span className="font-display text-2xl font-bold tracking-wider text-white">
            REAL ARENA
          </span>
        </div>

        <div className="relative z-10 max-w-lg space-y-4">
          <h1 className="font-display text-4xl xl:text-5xl font-bold text-white leading-tight">
            Multiplayer Augmented Reality Tactical Arena
          </h1>
          <p className="text-base text-slate-300 leading-relaxed">
            Turn real-world neighborhoods and plazas into synchronized AR arenas. Track missions on
            the live GPS World Map, scan 3D markers in Camera Mode, and squad up with friends
            across devices.
          </p>
          <div className="flex items-center gap-3 text-xs text-slate-400 pt-2">
            <span>Live Camera AR</span>
            <span aria-hidden="true">·</span>
            <span>GPS World Map</span>
            <span aria-hidden="true">·</span>
            <span>Real-Time Multiplayer</span>
            <span aria-hidden="true">·</span>
            <span>Squad Voice & Chat</span>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-center p-5 sm:p-10">
        <div className="w-full max-w-md space-y-6">
          <div className="space-y-1.5">
            <p className="lg:hidden font-display text-xl font-bold tracking-wider text-cyan-400">
              REAL ARENA
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
              {mode === 'login' ? 'Operative Sign In' : 'Create Arena Account'}
            </h2>
            <p className="text-sm text-slate-400">
              {mode === 'login'
                ? 'Sync your level, XP, friends, and missions across phones.'
                : 'Register with email & password or continue instantly with Google.'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#0d121f] border border-white/10">
            <button
              type="button"
              onClick={() => {
                clearAuthError();
                setMode('login');
              }}
              className={`min-h-[40px] rounded-lg text-sm font-semibold transition-colors ${
                mode === 'login'
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Log In
            </button>
            <button
              type="button"
              onClick={() => {
                clearAuthError();
                setMode('signup');
              }}
              className={`min-h-[40px] rounded-lg text-sm font-semibold transition-colors ${
                mode === 'signup'
                  ? 'bg-violet-500 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Sign Up
            </button>
          </div>

          {authError && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-200 leading-relaxed">
              {authError}
            </div>
          )}

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">Email Address</span>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="operative@example.com"
                  className="w-full min-h-[46px] rounded-xl bg-[#0d121f] border border-white/15 pl-10 pr-4 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                />
              </div>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">Password</span>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full min-h-[46px] rounded-xl bg-[#0d121f] border border-white/15 pl-10 pr-11 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-400 hover:text-white"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-cyan-500 to-violet-500 hover:from-cyan-400 hover:to-violet-400 text-slate-950 font-bold text-sm flex items-center justify-center gap-2 transition-all disabled:opacity-50"
            >
              {mode === 'signup' ? (
                <>
                  <UserPlus className="w-4 h-4" />
                  {submitting ? 'Creating Account...' : 'Create Email Account'}
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  {submitting ? 'Signing In...' : 'Log In'}
                </>
              )}
            </button>
          </form>

          <div className="flex items-center gap-3">
            <div className="h-px flex-1 bg-white/10" />
            <span className="text-xs text-slate-500">or</span>
            <div className="h-px flex-1 bg-white/10" />
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={handleGoogleSignIn}
            className="w-full min-h-[48px] rounded-xl bg-[#0d121f] hover:bg-[#141b2e] border border-white/15 text-white font-semibold text-sm flex items-center justify-center gap-2.5 transition-colors disabled:opacity-50"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
            Continue with Google
          </button>
        </div>
      </div>
    </div>
  );
}
