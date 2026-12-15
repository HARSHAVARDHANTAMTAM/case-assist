import React, { useEffect, useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { Database, Eye, EyeOff, KeyRound, Loader2, Lock, X } from 'lucide-react';
import { ADMIN_EMAIL, auth, googleProvider } from '../firebase';
import type { DatabaseSession } from '../types/case';

interface DatabaseLoginModalProps {
  configured: boolean;
  onSuccess: (session: DatabaseSession, nowConfigured: boolean) => void;
  onClose: () => void;
}

export const DatabaseLoginModal: React.FC<DatabaseLoginModalProps> = ({
  configured,
  onSuccess,
  onClose,
}) => {
  const [username, setUsername] = useState('dbadmin');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setUsername('dbadmin');
    setPassword('');
    setErrorMsg(null);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setErrorMsg('Please enter both administrator username and password.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const endpoint = configured ? '/api/database/login' : '/api/database/setup';
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          password,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Database authentication failed.');
      }

      onSuccess(
        {
          token: data.token,
          username: data.username,
          displayName: data.displayName || 'Database Administrator',
          authMethod: 'portal',
        },
        true
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to access database.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminGoogleSignIn = async () => {
    setGoogleLoading(true);
    setErrorMsg(null);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const signedUser = result.user;
      if (
        !signedUser.emailVerified ||
        signedUser.email?.toLowerCase() !== ADMIN_EMAIL.toLowerCase()
      ) {
        throw new Error(
          `Access restricted. Sign in with the authorized administrator account (${ADMIN_EMAIL}) or use Database Admin credentials above.`
        );
      }
      const idToken = await signedUser.getIdToken();
      onSuccess(
        {
          token: idToken,
          username: signedUser.email || 'admin',
          displayName: signedUser.displayName || 'Firebase Administrator',
          authMethod: 'firebase',
        },
        configured
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Google administrator sign-in failed.'
      );
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="db-login-title"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 dark:bg-indigo-600 text-white flex items-center justify-center shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h2
                id="db-login-title"
                className="text-base font-bold text-slate-900 dark:text-white font-display"
              >
                Database Administration
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Verified User Directory &amp; Case Records Access
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Close database login"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-6 space-y-4">
          {!configured && (
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200 space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                First-Run Database Password Setup
              </div>
              <p className="leading-relaxed">
                No password is configured yet for <span className="font-mono font-semibold">dbadmin</span>.
                Set a password below to claim and unlock the user database console.
              </p>
            </div>
          )}

          <div>
            <label
              htmlFor="db-username"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Database Admin ID
            </label>
            <input
              id="db-username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              className="w-full px-3.5 py-2.5 text-sm font-mono bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
              placeholder="dbadmin"
            />
          </div>

          <div>
            <label
              htmlFor="db-password"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {configured ? 'Access Password' : 'Create Access Password'}
            </label>
            <div className="relative">
              <input
                id="db-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={configured ? 'current-password' : 'new-password'}
                className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                placeholder="Enter administrator password"
                autoFocus
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {errorMsg && (
            <div className="px-3.5 py-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 text-xs text-red-700 dark:text-red-300 font-medium">
              {errorMsg}
            </div>
          )}

          <div className="pt-1 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || googleLoading}
              className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-lg shadow-sm transition-colors disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Lock className="w-3.5 h-3.5" />
              )}
              {configured ? 'Unlock Database' : 'Set Password & Open'}
            </button>
          </div>

          <div className="relative py-2">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-slate-200 dark:border-slate-800" />
            </div>
            <div className="relative flex justify-center text-[11px]">
              <span className="px-2 bg-white dark:bg-slate-900 text-slate-400">
                Or verify with Admin Google Account
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={googleLoading || submitting}
            onClick={() => void handleAdminGoogleSignIn()}
            className="w-full py-2.5 px-4 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
          >
            {googleLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Database className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            )}
            Continue with Admin Google Account
          </button>
        </form>
      </div>
    </div>
  );
};
